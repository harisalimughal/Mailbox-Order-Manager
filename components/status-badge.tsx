import { STATUS_LABEL } from "@/lib/client/format";
import type { OrderStatus } from "@/lib/client/types";

export function StatusBadge({ status, large = false }: { status: OrderStatus; large?: boolean }) {
  return <span className={`badge badge--${status}${large ? " badge--large" : ""}`}>{STATUS_LABEL[status]}</span>;
}
