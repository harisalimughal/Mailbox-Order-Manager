import { z } from "zod";

const DOMAIN_PATTERN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const createOrderSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(DOMAIN_PATTERN, "Enter a valid domain, for example example.com"),
  provider: z.enum(["GOOGLE", "MICROSOFT"]),
  mailboxCount: z.number().int().min(1).max(50),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
