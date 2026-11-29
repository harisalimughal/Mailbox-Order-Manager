import { describe, expect, test } from "vitest";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  toErrorResponse,
} from "./errors";

describe("toErrorResponse", () => {
  test("maps ValidationError to 400", () => {
    const { status, body } = toErrorResponse(new ValidationError("bad input"));
    expect(status).toBe(400);
    expect(body).toEqual({ error: { code: "VALIDATION_ERROR", message: "bad input" } });
  });

  test.each([
    [new UnauthorizedError(), 401, "UNAUTHORIZED"],
    [new ForbiddenError(), 403, "FORBIDDEN"],
    [new NotFoundError(), 404, "NOT_FOUND"],
    [new ConflictError("taken"), 409, "CONFLICT"],
  ])("maps %o to %i %s", (error, status, code) => {
    const result = toErrorResponse(error);
    expect(result.status).toBe(status);
    expect(result.body.error.code).toBe(code);
  });

  test("maps an unknown error to 500 without leaking its message", () => {
    const { status, body } = toErrorResponse(new Error("db password is hunter2"));
    expect(status).toBe(500);
    expect(body).toEqual({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });
});
