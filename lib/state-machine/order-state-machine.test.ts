import { describe, expect, test } from "vitest";
import {
  InvalidTransitionError,
  ORDER_EVENTS,
  ORDER_STATUSES,
  transition,
  type OrderEvent,
  type OrderStatus,
} from "./order-state-machine";

const VALID: Array<[OrderStatus, OrderEvent, OrderStatus]> = [
  ["PENDING", "START_PROVISIONING", "PROVISIONING"],
  ["PROVISIONING", "MARK_ACTIVE", "ACTIVE"],
  ["PROVISIONING", "MARK_FAILED", "FAILED"],
  ["FAILED", "RETRY", "PENDING"],
];

describe("order state machine", () => {
  test.each(VALID)("%s + %s -> %s", (from, event, to) => {
    expect(transition(from, event)).toBe(to);
  });

  // Every (status, event) pair not listed above must be rejected, so a new
  // event or status can't silently become allowed.
  const invalid = ORDER_STATUSES.flatMap((from) =>
    ORDER_EVENTS.filter((event) => !VALID.some(([f, e]) => f === from && e === event)).map(
      (event) => [from, event] as const,
    ),
  );

  test.each(invalid)("%s + %s is rejected", (from, event) => {
    expect(() => transition(from, event)).toThrow(InvalidTransitionError);
  });

  test("ACTIVE is terminal", () => {
    for (const event of ORDER_EVENTS) {
      expect(() => transition("ACTIVE", event)).toThrow(InvalidTransitionError);
    }
  });

  test("rejection maps to a 409 with a readable message", () => {
    try {
      transition("PENDING", "RETRY");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidTransitionError);
      expect((error as InvalidTransitionError).status).toBe(409);
      expect((error as InvalidTransitionError).message).toBe("Cannot RETRY an order that is PENDING");
    }
  });
});
