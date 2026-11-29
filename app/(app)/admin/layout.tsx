import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth/session";

// Page-level guard for a nicer redirect. The retry API checks the role on its own regardless.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await getPageSession();
  if (session?.role !== "ADMIN") redirect("/orders");
  return children;
}
