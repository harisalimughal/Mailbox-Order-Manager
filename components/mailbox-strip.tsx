import { pluralize } from "@/lib/client/format";
import type { MailboxSummary, OrderStatus } from "@/lib/client/types";

// One segment per mailbox: ready first, then failed, then the rest. While the order is
// being provisioned, the remaining mailboxes show as in progress rather than idle.
export function MailboxStrip({ summary, orderStatus }: { summary: MailboxSummary; orderStatus: OrderStatus }) {
  const total = summary.ACTIVE + summary.FAILED + summary.PENDING;
  const waiting = orderStatus === "PROVISIONING" ? "WORKING" : "PENDING";
  const segments = [
    ...Array<string>(summary.ACTIVE).fill("ACTIVE"),
    ...Array<string>(summary.FAILED).fill("FAILED"),
    ...Array<string>(summary.PENDING).fill(waiting),
  ];

  return (
    <div>
      <div className="strip" aria-hidden="true">
        {segments.map((fill, i) => (
          <span key={i} className={`fill-${fill}`} />
        ))}
      </div>
      <div className="strip__caption">
        {summary.ACTIVE} of {pluralize(total, "mailbox", "mailboxes")} ready
        {summary.FAILED > 0 && `, ${summary.FAILED} failed`}
      </div>
    </div>
  );
}
