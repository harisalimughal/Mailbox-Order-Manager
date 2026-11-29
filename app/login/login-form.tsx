"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { safeNextPath } from "@/lib/auth/page-access";
import { apiFetch, ApiError } from "@/lib/client/api";
import { Notice } from "@/components/states";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await apiFetch(
        "/api/auth/login",
        { method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) },
        { redirectOnUnauthorized: false },
      );
      router.replace(safeNextPath(searchParams.get("next")));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign in failed. Try again.");
      setSubmitting(false);
    }
  }

  return (
    <form className="login__form" onSubmit={onSubmit}>
      {error && <Notice tone="error">{error}</Notice>}
      <label className="field">
        <span className="field__label">Email</span>
        <input className="input" name="email" type="email" autoComplete="username" required autoFocus />
      </label>
      <label className="field">
        <span className="field__label">Password</span>
        <input className="input" name="password" type="password" autoComplete="current-password" required />
      </label>
      <button type="submit" className="button" disabled={submitting}>
        {submitting ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
