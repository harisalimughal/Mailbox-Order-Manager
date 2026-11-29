import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth/session";

// Home sends each role to its own dashboard.
export default async function HomePage() {
  const session = await getPageSession();
  if (!session) redirect("/login");
  redirect(session.role === "ADMIN" ? "/admin/orders" : "/orders");
}
