"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Me = { id: string; email: string; role: "CUSTOMER" | "ADMIN" };

export function SessionStatus() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => (body ? setMe(body.user) : router.replace("/login")));
  }, [router]);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  if (!me) return <p>Loading...</p>;
  return (
    <p>
      Signed in as <strong>{me.email}</strong> ({me.role.toLowerCase()}).{" "}
      <button type="button" onClick={signOut}>
        Sign out
      </button>
    </p>
  );
}
