import { Suspense } from "react";
import { OrderListView } from "@/components/orders/order-list-view";

export const metadata = { title: "All orders | Mailbox Orders" };

export default function AdminOrdersPage() {
  return (
    <Suspense>
      <OrderListView mode="admin" />
    </Suspense>
  );
}
