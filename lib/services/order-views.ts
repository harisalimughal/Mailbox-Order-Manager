import type { AuditLog, MailboxStatus, Order } from "@prisma/client";
import type { OrderDetailRecord, OrderListRecord } from "@/lib/repositories/order-repository";

// claimToken and leaseExpiresAt are worker internals and never leave the server.
type Internal = "claimToken" | "leaseExpiresAt";
export type OrderView<T extends Order> = Omit<T, Internal>;

export function toOrderView<T extends Order>(order: T): OrderView<T> {
  const { claimToken: _claimToken, leaseExpiresAt: _leaseExpiresAt, ...view } = order;
  return view;
}

export type MailboxSummary = Record<MailboxStatus, number>;

// List rows carry mailbox counts, not every mailbox, so a page of orders stays small.
export function toOrderListItem(order: OrderListRecord) {
  const { mailboxes, ...rest } = order;
  const mailboxSummary: MailboxSummary = { PENDING: 0, ACTIVE: 0, FAILED: 0 };
  for (const mailbox of mailboxes) mailboxSummary[mailbox.status] += 1;
  return { ...toOrderView(rest), mailboxSummary };
}

export type AuditLogView = AuditLog & { actorEmail: string | null };

export function toOrderDetailView(order: OrderDetailRecord, actorEmails: Map<string, string>) {
  const auditLogs: AuditLogView[] = order.auditLogs.map((log) => ({
    ...log,
    // null actor means the worker made the change.
    actorEmail: log.actorUserId ? (actorEmails.get(log.actorUserId) ?? null) : null,
  }));
  return { ...toOrderView(order), auditLogs };
}

export type OrderDetailView = ReturnType<typeof toOrderDetailView>;
