import { AppError } from "@/lib/errors";

export const ORDER_STATUSES = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_EVENTS = ["START_PROVISIONING", "MARK_ACTIVE", "MARK_FAILED", "RETRY"] as const;
export type OrderEvent = (typeof ORDER_EVENTS)[number];

// Role-agnostic on purpose: who may trigger RETRY is checked in the service layer.
const TRANSITIONS: Record<OrderStatus, Partial<Record<OrderEvent, OrderStatus>>> = {
  PENDING: { START_PROVISIONING: "PROVISIONING" },
  PROVISIONING: { MARK_ACTIVE: "ACTIVE", MARK_FAILED: "FAILED" },
  ACTIVE: {},
  FAILED: { RETRY: "PENDING" },
};

export class InvalidTransitionError extends AppError {
  constructor(from: OrderStatus, event: OrderEvent) {
    super(`Cannot ${event} an order that is ${from}`, 409, "INVALID_TRANSITION");
  }
}

export function transition(current: OrderStatus, event: OrderEvent): OrderStatus {
  const next = TRANSITIONS[current][event];
  if (!next) throw new InvalidTransitionError(current, event);
  return next;
}
