import { describe, expect, test } from "vitest";
import { decidePageAccess, safeNextPath } from "./page-access";

const customer = { userId: "c", role: "CUSTOMER" as const };
const admin = { userId: "a", role: "ADMIN" as const };

describe("decidePageAccess", () => {
  test.each([
    ["/", "/login"],
    ["/orders", "/login?next=%2Forders"],
    ["/orders/abc", "/login?next=%2Forders%2Fabc"],
    ["/admin/orders", "/login?next=%2Fadmin%2Forders"],
  ])("logged out: %s redirects to %s", (path, target) => {
    expect(decidePageAccess(path, null)).toBe(target);
  });

  test("logged out can see the login page", () => {
    expect(decidePageAccess("/login", null)).toBeNull();
  });

  test("a customer is sent away from admin pages", () => {
    expect(decidePageAccess("/admin/orders", customer)).toBe("/");
    expect(decidePageAccess("/admin", customer)).toBe("/");
  });

  test("an admin can open admin pages and order pages", () => {
    expect(decidePageAccess("/admin/orders", admin)).toBeNull();
    expect(decidePageAccess("/orders/abc", admin)).toBeNull();
  });

  test("middleware never redirects away from /login, even with a token (the page checks the database)", () => {
    // Regression: a signed token for a deleted user used to loop between /login and /.
    expect(decidePageAccess("/login", customer)).toBeNull();
    expect(decidePageAccess("/login", admin)).toBeNull();
  });

  test("does not treat look-alike paths as admin pages", () => {
    expect(decidePageAccess("/administrator", customer)).toBeNull();
  });
});

describe("safeNextPath", () => {
  test.each([
    ["/orders/abc", "/orders/abc"],
    [null, "/"],
    ["", "/"],
    ["https://evil.example/phish", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["orders", "/"],
  ])("safeNextPath(%j) -> %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
