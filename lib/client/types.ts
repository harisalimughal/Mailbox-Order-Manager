// Shapes of what the API returns, as the browser sees them (dates arrive as strings).
export type Role = "CUSTOMER" | "ADMIN";
export type OrderStatus = "PENDING" | "PROVISIONING" | "ACTIVE" | "FAILED";
export type MailboxStatus = "PENDING" | "ACTIVE" | "FAILED";
export type Provider = "GOOGLE" | "MICROSOFT";

export type MailboxSummary = Record<MailboxStatus, number>;

export type OrderListItem = {
  id: string;
  customerId: string;
  customer: { email: string };
  domain: string;
  provider: Provider;
  mailboxCount: number;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  mailboxSummary: MailboxSummary;
};

export type OrderPage = {
  items: OrderListItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type Mailbox = {
  id: string;
  index: number;
  emailAddress: string | null;
  status: MailboxStatus;
  updatedAt: string;
};

export type AuditEntry = {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorUserId: string | null;
  actorEmail: string | null;
  reason: string | null;
  createdAt: string;
};

export type OrderDetail = Omit<OrderListItem, "mailboxSummary"> & {
  mailboxes: Mailbox[];
  auditLogs: AuditEntry[];
};

export type CreateOrderInput = { domain: string; provider: Provider; mailboxCount: number };

export const IN_FLIGHT_STATUSES: readonly OrderStatus[] = ["PENDING", "PROVISIONING"];

export function isInFlight(status: OrderStatus): boolean {
  return IN_FLIGHT_STATUSES.includes(status);
}
