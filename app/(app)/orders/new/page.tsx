import Link from "next/link";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth/session";
import { CreateOrderForm } from "@/components/orders/create-order-form";

export const metadata = { title: "New order | Mailbox Orders" };

export default async function NewOrderPage() {
  const session = await getPageSession();
  if (session?.role === "ADMIN") redirect("/admin/orders");

  return (
    <>
      <Link href="/orders" className="back-link">
        Your orders
      </Link>
      <div className="page-head">
        <div>
          <h1>New order</h1>
          <p>Choose a domain, a provider and how many mailboxes you need.</p>
        </div>
      </div>
      <CreateOrderForm />
    </>
  );
}
