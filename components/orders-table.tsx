import Link from "next/link";
import { PROVIDER_LABEL, formatDateTime } from "@/lib/client/format";
import type { OrderListItem } from "@/lib/client/types";
import { MailboxStrip } from "./mailbox-strip";
import { StatusBadge } from "./status-badge";

type Props = {
  orders: OrderListItem[];
  detailHref: (id: string) => string;
  showCustomer?: boolean;
  // Admin only: rendered for FAILED rows.
  renderRetry?: (order: OrderListItem) => React.ReactNode;
};

export function OrdersTable({ orders, detailHref, showCustomer = false, renderRetry }: Props) {
  return (
    <table className="table table--orders">
      <thead>
        <tr>
          <th scope="col">Domain</th>
          {showCustomer && <th scope="col">Customer</th>}
          <th scope="col">Mailboxes</th>
          <th scope="col">Status</th>
          <th scope="col" className="num">
            Placed
          </th>
          {renderRetry && (
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {orders.map((order) => (
          <tr key={order.id}>
            <td>
              <Link href={detailHref(order.id)} className="row-link">
                {order.domain}
              </Link>
              <span className="cell-sub">{PROVIDER_LABEL[order.provider]}</span>
            </td>
            {showCustomer && <td>{order.customer.email}</td>}
            <td>
              <MailboxStrip summary={order.mailboxSummary} orderStatus={order.status} />
            </td>
            <td>
              <StatusBadge status={order.status} />
            </td>
            <td className="num muted">
              <time dateTime={order.createdAt}>{formatDateTime(order.createdAt)}</time>
            </td>
            {renderRetry && <td className="row-action">{order.status === "FAILED" ? renderRetry(order) : null}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
