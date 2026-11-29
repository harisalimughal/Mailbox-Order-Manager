import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth/session";
import { OrderListView } from "@/components/orders/order-list-view";

export const metadata = { title: "Your orders | Mailbox Orders" };

export default async function CustomerOrdersPage() {
  const session = await getPageSession();
  if (session?.role === "ADMIN") redirect("/admin/orders");

  return (
    <Suspense>
      <OrderListView mode="customer" />
    </Suspense>
  );
}
