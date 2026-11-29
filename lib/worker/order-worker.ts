import { randomUUID } from "node:crypto";
import type { Mailbox, MailboxStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { ProviderRegistry } from "@/lib/providers/provider-registry";
import { orderRepository, type OrderWithMailboxes } from "@/lib/repositories/order-repository";
import { orderClaimRepository } from "@/lib/repositories/order-claim-repository";
import { mailboxRepository } from "@/lib/repositories/mailbox-repository";
import { auditLogRepository } from "@/lib/repositories/audit-log-repository";
import { transition } from "@/lib/state-machine/order-state-machine";
import { runWithConcurrency } from "./run-with-concurrency";

export type WorkerConfig = {
  workerId: string;
  providers: ProviderRegistry;
  leaseMs: number;
  mailboxConcurrency: number;
  log?: (message: string) => void;
};

export type Claim = { order: OrderWithMailboxes; claimToken: string; takeover: boolean };
export type ProcessResult = { orderId: string; outcome: "ACTIVE" | "FAILED" | "LEASE_LOST" };

class LeaseLostError extends Error {}

export function createOrderWorker(config: WorkerConfig) {
  const log = config.log ?? (() => {});

  async function claimNextOrder(): Promise<Claim | null> {
    return prisma.$transaction(async (tx) => {
      const row = await orderClaimRepository.lockNextClaimable(tx);
      if (!row) return null;

      // A takeover keeps the order in PROVISIONING; a fresh claim has to be a legal transition.
      const takeover = row.status === "PROVISIONING";
      const next = takeover ? row.status : transition(row.status, "START_PROVISIONING");
      const claimToken = randomUUID();

      await orderClaimRepository.assignClaim(tx, row.id, next, claimToken, config.leaseMs);
      await auditLogRepository.record(tx, {
        orderId: row.id,
        fromStatus: row.status,
        toStatus: next,
        actorUserId: null,
        reason: takeover
          ? `Lease expired, taken over by worker ${config.workerId}`
          : `Claimed by worker ${config.workerId}`,
      });

      const order = await orderRepository.findByIdWithMailboxes(tx, row.id);
      if (!order) throw new Error(`Order ${row.id} vanished while being claimed`);
      return { order, claimToken, takeover };
    });
  }

  async function recordMailboxResult(
    claim: Claim,
    mailbox: Mailbox,
    status: MailboxStatus,
    emailAddress: string | null,
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      // The fenced lease renewal also takes the order row lock, so a takeover
      // can't slip in between this ownership check and the mailbox write.
      const stillOwner = await orderClaimRepository.renewLeaseIfOwner(
        tx,
        claim.order.id,
        claim.claimToken,
        config.leaseMs,
      );
      if (!stillOwner) throw new LeaseLostError();
      await mailboxRepository.recordResult(tx, mailbox.id, status, emailAddress);
    });
  }

  async function provisionMailboxes(claim: Claim): Promise<void> {
    const { order } = claim;
    const provider = config.providers[order.provider];
    // Only PENDING mailboxes: ACTIVE ones are done, FAILED ones wait for an admin retry.
    const pending = order.mailboxes.filter((m) => m.status === "PENDING");
    let leaseLost = false;

    await runWithConcurrency(pending, config.mailboxConcurrency, async (mailbox) => {
      if (leaseLost) return;

      let status: MailboxStatus = "ACTIVE";
      let emailAddress: string | null = null;
      try {
        ({ emailAddress } = await provider.provision({
          idempotencyKey: mailbox.id,
          domain: order.domain,
          index: mailbox.index,
        }));
      } catch (error) {
        status = "FAILED";
        log(`order ${order.id} mailbox ${mailbox.index} failed: ${(error as Error).message}`);
      }

      if (leaseLost) return;
      try {
        await recordMailboxResult(claim, mailbox, status, emailAddress);
      } catch (error) {
        if (!(error instanceof LeaseLostError)) throw error;
        leaseLost = true;
      }
    });

    if (leaseLost) throw new LeaseLostError();
  }

  async function finishOrder(claim: Claim): Promise<"ACTIVE" | "FAILED"> {
    const { order } = claim;
    return prisma.$transaction(async (tx) => {
      if (!(await orderClaimRepository.lockIfOwner(tx, order.id, claim.claimToken))) {
        throw new LeaseLostError();
      }

      const counts = await mailboxRepository.countByStatus(tx, order.id);
      const event = counts.ACTIVE === order.mailboxCount ? "MARK_ACTIVE" : "MARK_FAILED";
      const next = transition("PROVISIONING", event);

      await orderRepository.updateStatusIfCurrent(tx, order.id, "PROVISIONING", next);
      await auditLogRepository.record(tx, {
        orderId: order.id,
        fromStatus: "PROVISIONING",
        toStatus: next,
        actorUserId: null,
        reason: `${counts.ACTIVE} of ${order.mailboxCount} mailboxes provisioned`,
      });
      return next as "ACTIVE" | "FAILED";
    });
  }

  async function processNextOrder(): Promise<ProcessResult | null> {
    const claim = await claimNextOrder();
    if (!claim) return null;
    const orderId = claim.order.id;
    log(`${claim.takeover ? "took over" : "claimed"} order ${orderId}`);

    try {
      await provisionMailboxes(claim);
      const outcome = await finishOrder(claim);
      log(`order ${orderId} finished: ${outcome}`);
      return { orderId, outcome };
    } catch (error) {
      if (!(error instanceof LeaseLostError)) throw error;
      log(`lost the lease on order ${orderId}; another worker owns it now, stopping`);
      return { orderId, outcome: "LEASE_LOST" };
    }
  }

  return { claimNextOrder, processNextOrder };
}

export type OrderWorker = ReturnType<typeof createOrderWorker>;
