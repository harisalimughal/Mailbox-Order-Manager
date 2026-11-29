"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type { Role } from "@/lib/client/types";
import { Wordmark } from "./wordmark";

const NAV: Record<Role, { href: string; label: string }[]> = {
  CUSTOMER: [
    { href: "/orders", label: "Orders" },
    { href: "/orders/new", label: "New order" },
  ],
  ADMIN: [{ href: "/admin/orders", label: "All orders" }],
};

export function TopBar({ email, role }: { email: string; role: Role }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    router.replace("/login");
    router.refresh();
  }

  const links = NAV[role];
  // The most specific matching link is the current one (so "New order" wins over "Orders").
  const current = links
    .filter((l) => pathname === l.href || pathname.startsWith(`${l.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <Wordmark href={links[0]?.href ?? "/"} />
        <nav className="topnav" aria-label="Main">
          {links.map((link) => (
            <Link key={link.href} href={link.href} aria-current={current === link.href ? "page" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="account">
          <span className="account__email">{email}</span>
          <span className="role-tag">{role === "ADMIN" ? "Admin" : "Customer"}</span>
          <button type="button" className="button button--quiet button--small" onClick={signOut} disabled={signingOut}>
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </div>
    </header>
  );
}
