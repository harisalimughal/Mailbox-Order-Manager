import { STATUS_LABEL, formatDateTime } from "@/lib/client/format";
import type { AuditEntry } from "@/lib/client/types";

function describeChange(entry: AuditEntry): string {
  if (!entry.fromStatus) return `Created as ${STATUS_LABEL[entry.toStatus].toLowerCase()}`;
  if (entry.fromStatus === entry.toStatus) return `Still ${STATUS_LABEL[entry.toStatus].toLowerCase()}`;
  return `${STATUS_LABEL[entry.fromStatus]} to ${STATUS_LABEL[entry.toStatus].toLowerCase()}`;
}

// Newest first, since the latest change is what people look for.
export function AuditTimeline({ entries }: { entries: AuditEntry[] }) {
  const newestFirst = [...entries].reverse();
  return (
    <ol className="timeline">
      {newestFirst.map((entry) => (
        <li key={entry.id} data-to={entry.toStatus}>
          <div className="timeline__change">{describeChange(entry)}</div>
          {entry.reason && <p className="timeline__reason">{entry.reason}</p>}
          <div className="timeline__meta">
            {entry.actorEmail ?? "Provisioning worker"}, <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
          </div>
        </li>
      ))}
    </ol>
  );
}
