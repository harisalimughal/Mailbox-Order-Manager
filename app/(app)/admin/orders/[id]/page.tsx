import { Suspense } from "react";
import { OrderDetailView } from "@/components/orders/order-detail-view";

export const metadata = { title: "Order | Mailbox Orders" };

export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <OrderDetailView orderId={id} canRetry backHref="/admin/orders" backLabel="All orders" />
    </Suspense>
  );
}
