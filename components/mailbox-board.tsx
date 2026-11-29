import { MAILBOX_STATUS_LABEL } from "@/lib/client/format";
import type { Mailbox, OrderStatus } from "@/lib/client/types";

type CellState = "ACTIVE" | "FAILED" | "WORKING" | "PENDING";

function cellState(mailbox: Mailbox, orderStatus: OrderStatus): CellState {
  if (mailbox.status === "PENDING" && orderStatus === "PROVISIONING") return "WORKING";
  return mailbox.status;
}

const CELL_LABEL: Record<CellState, string> = {
  ACTIVE: MAILBOX_STATUS_LABEL.ACTIVE,
  FAILED: MAILBOX_STATUS_LABEL.FAILED,
  WORKING: "Being set up",
  PENDING: MAILBOX_STATUS_LABEL.PENDING,
};

export function MailboxBoard({ mailboxes, orderStatus }: { mailboxes: Mailbox[]; orderStatus: OrderStatus }) {
  const counts: Record<CellState, number> = { ACTIVE: 0, FAILED: 0, WORKING: 0, PENDING: 0 };
  for (const mailbox of mailboxes) counts[cellState(mailbox, orderStatus)] += 1;

  return (
    <>
      <ol className="board" aria-label="Mailboxes">
        {mailboxes.map((mailbox) => {
          const state = cellState(mailbox, orderStatus);
          const label = `Mailbox ${mailbox.index}: ${CELL_LABEL[state]}${mailbox.emailAddress ? `, ${mailbox.emailAddress}` : ""}`;
          return (
            <li key={mailbox.id} className={`board__cell board__cell--${state}`} title={label} aria-label={label}>
              {mailbox.index}
            </li>
          );
        })}
      </ol>
      <ul className="legend">
        {(["ACTIVE", "WORKING", "PENDING", "FAILED"] as const)
          .filter((state) => counts[state] > 0)
          .map((state) => (
            <li key={state}>
              <i className={`fill-${state}`} aria-hidden="true" />
              {CELL_LABEL[state]}: {counts[state]}
            </li>
          ))}
      </ul>
    </>
  );
}

export function MailboxBoardPreview({ count }: { count: number }) {
  return (
    <ol className="board" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="board__cell" />
      ))}
    </ol>
  );
}
