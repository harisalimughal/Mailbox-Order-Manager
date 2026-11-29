import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/auth/session";
import { Wordmark } from "@/components/wordmark";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in | Mailbox Orders" };

export default async function LoginPage() {
  // Checked against the database, so a stale cookie shows the form instead of looping.
  if (await getPageSession()) redirect("/");

  return (
    <main className="login">
      <div className="login__card">
        <Wordmark href="/login" />
        <h1>Sign in</h1>
        <p>Track your mailbox orders, or manage everyone&apos;s if you&apos;re an admin.</p>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
