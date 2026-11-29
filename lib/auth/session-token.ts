import { SignJWT, jwtVerify } from "jose";
import type { ActingUser } from "@/lib/auth/acting-user";

// No Prisma or Node-only imports here: middleware runs on the Edge runtime and uses this file.
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MIN_SECRET_LENGTH = 32;
const EXAMPLE_SECRET = "local-dev-only-secret-change-me-in-production";

function secretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET must be set to at least ${MIN_SECRET_LENGTH} characters`);
  }
  if (process.env.NODE_ENV === "production" && secret === EXAMPLE_SECRET) {
    throw new Error("SESSION_SECRET is still the example value from .env.example; set a real one");
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(user: ActingUser): Promise<string> {
  return new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS)
    .sign(secretKey());
}

export async function verifySessionToken(token: string): Promise<ActingUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ["HS256"],
      currentDate: new Date(),
    });
    const role = payload.role;
    if (!payload.sub || (role !== "CUSTOMER" && role !== "ADMIN")) return null;
    return { userId: payload.sub, role };
  } catch {
    return null;
  }
}
