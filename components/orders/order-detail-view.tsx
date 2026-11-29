"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { MAILBOX_STATUS_LABEL, PROVIDER_LABEL, formatDateTime, pluralize } from "@/lib/client/format";
import type { OrderDetail } from "@/lib/client/types";
import { isInFlight } from "@/lib/client/types";
import { usePolledQuery } from "@/lib/client/use-polled-query";
import { useRetryOrder } from "@/lib/client/use-retry-order";
import { AuditTimeline } from "@/components/audit-timeline";
import { MailboxBoard } from "@/components/mailbox-board";
import { ErrorState, Notice } from "@/components/states";
import { StatusBadge } from "@/components/status-badge";

type Props = { orderId: string; canRetry: boolean; backHref: string; backLabel: string };

export function OrderDetailView({ orderId, canRetry, backHref, backLabel }: Props) {
  const justPlaced = useSearchParams().get("placed") === "1";
  const { data: order, error, refresh } = usePolledQuery<OrderDetail>(`/api/orders/${encodeURIComponent(orderId)}`, {
    intervalMs: 2000,
    shouldPoll: (o) => isInFlight(o.status),
  });
  const { retry, pendingId, error: retryError } = useRetryOrder(refresh);

  const back = (
    <Link href={backHref} className="back-link">
      {backLabel}
    </Link>
  );

  if (!order) {
    return (
      <>
        {back}
        {error ? (
          <section className="panel">
            {error.status === 404 ? (
              <ErrorState message="This order doesn't exist, or it belongs to another account." />
            ) : (
              <ErrorState message={error.message} onRetry={refresh} />
            )}
          </section>
        ) : (
          <p className="state muted" role="status">
            Loading order...
          </p>
        )}
      </>
    );
  }

  const ready = order.mailboxes.filter((m) => m.status === "ACTIVE").length;
  const inFlight = isInFlight(order.status);

  return (
    <>
      {back}

      {justPlaced && order.status === "PENDING" && (
        <Notice tone="success">Order placed. Your mailboxes will start being set up in a moment.</Notice>
      )}
      {retryError && <Notice tone="error">{retryError.message}</Notice>}
      {error && <Notice tone="error">Lost contact with the server. Showing the last known state.</Notice>}

      <div className="detail-head">
        <div>
          <div className="detail-title">
            <h1>{order.domain}</h1>
            <StatusBadge status={order.status} large />
          </div>
          <dl className="facts">
            <div>
              <dt>Provider</dt>
              <dd>{PROVIDER_LABEL[order.provider]}</dd>
            </div>
            <div>
              <dt>Mailboxes</dt>
              <dd>
                {ready} of {order.mailboxCount} ready
              </dd>
            </div>
            <div>
              <dt>Placed</dt>
              <dd>
                <time dateTime={order.createdAt}>{formatDateTime(order.createdAt)}</time>
              </dd>
            </div>
            {canRetry && (
              <div>
                <dt>Customer</dt>
                <dd>{order.customer.email}</dd>
              </div>
            )}
            <div>
              <dt>Order ID</dt>
              <dd className="mono">{order.id}</dd>
            </div>
          </dl>
        </div>
        {canRetry && order.status === "FAILED" && (
          <button type="button" className="button" onClick={() => retry(order.id)} disabled={pendingId === order.id}>
            {pendingId === order.id ? "Retrying..." : "Retry failed mailboxes"}
          </button>
        )}
      </div>

      <div className="detail-grid">
        <section className="panel" aria-labelledby="mailboxes-heading">
          <div className="panel__head">
            <h2 id="mailboxes-heading">Mailboxes</h2>
            <span className="updating" aria-live="polite">
              {inFlight ? "Updating automatically" : pluralize(order.mailboxCount, "mailbox", "mailboxes")}
            </span>
          </div>
          <div className="panel__body">
            <MailboxBoard mailboxes={order.mailboxes} orderStatus={order.status} />
            <div className="mailbox-list">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Address</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {order.mailboxes.map((mailbox) => (
                    <tr key={mailbox.id}>
                      <td className="muted">{mailbox.index}</td>
                      <td>
                        {mailbox.emailAddress ? (
                          <span className="mono">{mailbox.emailAddress}</span>
                        ) : (
                          <span className="muted">Not created yet</span>
                        )}
                      </td>
                      <td>{MAILBOX_STATUS_LABEL[mailbox.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="panel" aria-labelledby="activity-heading">
          <div className="panel__head">
            <h2 id="activity-heading">Activity</h2>
          </div>
          <div className="panel__body">
            <AuditTimeline entries={order.auditLogs} />
          </div>
        </section>
      </div>
    </>
  );
}
