import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth/session";
import { TopBar } from "@/components/top-bar";

// Every signed-in page shares this frame. The session check here (unlike middleware)
// hits the database, so a deleted user is sent to login even with a valid-looking cookie.
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getPageSession();
  if (!session) redirect("/login");

  return (
    <>
      <TopBar email={session.email} role={session.role} />
      <main className="page">{children}</main>
    </>
  );
}
