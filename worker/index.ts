import { hostname } from "node:os";
import { prisma } from "@/lib/db/prisma";
import { createProviderRegistry } from "@/lib/providers/provider-registry";
import { loadWorkerSettings } from "@/lib/worker/config";
import { createOrderWorker } from "@/lib/worker/order-worker";

const settings = loadWorkerSettings();
const workerId = `${hostname()}-${process.pid}`;
const log = (message: string) => console.log(`${new Date().toISOString()} [worker ${workerId}] ${message}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const worker = createOrderWorker({
  workerId,
  providers: createProviderRegistry({ failureRate: settings.failureRate }),
  leaseMs: settings.leaseMs,
  mailboxConcurrency: settings.mailboxConcurrency,
  log,
});

let stopping = false;
function requestStop(signal: string): void {
  if (stopping) {
    log("second signal, exiting now; the lease lets another worker resume this order");
    process.exit(1);
  }
  stopping = true;
  log(`${signal} received, finishing the current order before exiting (send again to force)`);
}
process.on("SIGINT", () => requestStop("SIGINT"));
process.on("SIGTERM", () => requestStop("SIGTERM"));

async function main(): Promise<void> {
  log(
    `started: poll ${settings.pollIntervalMs}ms, lease ${settings.leaseMs}ms, ` +
      `${settings.mailboxConcurrency} mailboxes at a time, failure rate ${settings.failureRate}`,
  );
  while (!stopping) {
    try {
      const result = await worker.processNextOrder();
      if (!result) await sleep(settings.pollIntervalMs);
    } catch (error) {
      // A DB hiccup shouldn't kill the worker; any order it held is recovered when its lease expires.
      log(`error: ${(error as Error).message}`);
      await sleep(settings.pollIntervalMs);
    }
  }
  await prisma.$disconnect();
  log("stopped");
}

void main();
