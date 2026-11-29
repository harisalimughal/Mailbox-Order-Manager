import { describe, expect, test } from "vitest";
import { createOrderSchema } from "./order-schemas";

const valid = { domain: "example.com", provider: "GOOGLE", mailboxCount: 5 };

describe("createOrderSchema", () => {
  test("accepts a valid order", () => {
    expect(createOrderSchema.safeParse(valid).success).toBe(true);
  });

  test("accepts mailboxCount at the boundaries (1 and 50)", () => {
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount: 1 }).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount: 50 }).success).toBe(true);
  });

  test("rejects mailboxCount outside 1 to 50, or not a whole number", () => {
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount: 0 }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount: 51 }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount: 2.5 }).success).toBe(false);
  });

  test("rejects an unrecognized provider", () => {
    expect(createOrderSchema.safeParse({ ...valid, provider: "YAHOO" }).success).toBe(false);
  });

  test("rejects a malformed domain", () => {
    expect(createOrderSchema.safeParse({ ...valid, domain: "not a domain" }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...valid, domain: "localhost" }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...valid, domain: "" }).success).toBe(false);
  });

  test("normalizes domain to lowercase and trims whitespace", () => {
    const result = createOrderSchema.parse({ ...valid, domain: "  Example.COM " });
    expect(result.domain).toBe("example.com");
  });
});
