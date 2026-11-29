import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth/session";
import { OrderDetailView } from "@/components/orders/order-detail-view";

export const metadata = { title: "Order | Mailbox Orders" };

export default async function CustomerOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getPageSession();
  if (session?.role === "ADMIN") redirect(`/admin/orders/${encodeURIComponent(id)}`);

  return (
    <Suspense>
      <OrderDetailView orderId={id} canRetry={false} backHref="/orders" backLabel="Your orders" />
    </Suspense>
  );
}
