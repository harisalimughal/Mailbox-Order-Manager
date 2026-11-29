import { z } from "zod";
import { ORDER_STATUSES } from "@/lib/state-machine/order-state-machine";

export const MAX_PAGE_SIZE = 50;

export const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(10),
  status: z.enum(ORDER_STATUSES).optional(),
  provider: z.enum(["GOOGLE", "MICROSOFT"]).optional(),
});

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
