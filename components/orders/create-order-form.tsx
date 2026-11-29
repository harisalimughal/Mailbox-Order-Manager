"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PROVIDER_LABEL, pluralize } from "@/lib/client/format";
import type { Provider } from "@/lib/client/types";
import { useCreateOrder } from "@/lib/client/use-create-order";
import { createOrderSchema } from "@/lib/validation/order-schemas";
import { MailboxBoardPreview } from "@/components/mailbox-board";
import { Notice } from "@/components/states";

const MIN = 1;
const MAX = 50;

type FieldErrors = Partial<Record<"domain" | "provider" | "mailboxCount", string>>;

export function CreateOrderForm() {
  const router = useRouter();
  const { submit, submitting, error } = useCreateOrder();
  const [domain, setDomain] = useState("");
  const [provider, setProvider] = useState<Provider>("GOOGLE");
  const [countText, setCountText] = useState("5");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const count = Number.parseInt(countText, 10);
  const previewCount = Number.isFinite(count) ? Math.min(Math.max(count, MIN), MAX) : MIN;

  function setCount(next: number) {
    setCountText(String(Math.min(Math.max(next, MIN), MAX)));
  }

  async function place() {
    // Same zod schema the API uses, so the form and the server agree on what's valid.
    const parsed = createOrderSchema.safeParse({ domain, provider, mailboxCount: Number(countText) });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof FieldErrors;
        errors[field] ??= field === "mailboxCount" ? `Enter a whole number from ${MIN} to ${MAX}` : issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    const order = await submit(parsed.data);
    if (order) router.push(`/orders/${order.id}?placed=1`);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void place();
  }

  return (
    <form className="form-layout" onSubmit={onSubmit} noValidate>
      <div className="panel">
        <div className="panel__body form-stack">
          {error && (
            <Notice
              tone="error"
              action={
                error.retryable ? (
                  <button type="button" className="button button--quiet button--small" onClick={() => void place()}>
                    Try again
                  </button>
                ) : undefined
              }
            >
              {error.status === 409
                ? "An order was already placed with different details from this form. Reload the page to start a new order."
                : error.message}
            </Notice>
          )}

          <label className="field">
            <span className="field__label">Domain</span>
            <input
              className="input"
              name="domain"
              placeholder="acme.com"
              autoComplete="off"
              spellCheck={false}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              aria-invalid={Boolean(fieldErrors.domain)}
              aria-describedby="domain-help"
            />
            <span id="domain-help" className={fieldErrors.domain ? "field__error" : "field__hint"}>
              {fieldErrors.domain ?? "The mailboxes are created on this domain."}
            </span>
          </label>

          <fieldset className="field" style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="field__label" style={{ marginBottom: 6 }}>
              Provider
            </legend>
            <div className="choice-group">
              {(["GOOGLE", "MICROSOFT"] as const).map((p) => (
                <label key={p} className="choice">
                  <input
                    type="radio"
                    name="provider"
                    value={p}
                    checked={provider === p}
                    onChange={() => setProvider(p)}
                  />
                  {PROVIDER_LABEL[p]}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="field">
            <label className="field__label" htmlFor="mailbox-count">
              Number of mailboxes
            </label>
            <div className="stepper">
              <button type="button" aria-label="One fewer" onClick={() => setCount(previewCount - 1)} disabled={previewCount <= MIN}>
                &minus;
              </button>
              <input
                id="mailbox-count"
                className="input"
                inputMode="numeric"
                value={countText}
                onChange={(e) => setCountText(e.target.value.replace(/[^\d]/g, ""))}
                onBlur={() => setCount(previewCount)}
                aria-invalid={Boolean(fieldErrors.mailboxCount)}
                aria-describedby="count-help"
              />
              <button type="button" aria-label="One more" onClick={() => setCount(previewCount + 1)} disabled={previewCount >= MAX}>
                +
              </button>
            </div>
            <span id="count-help" className={fieldErrors.mailboxCount ? "field__error" : "field__hint"}>
              {fieldErrors.mailboxCount ?? `Between ${MIN} and ${MAX}.`}
            </span>
          </div>

          <div className="form-actions">
            <button type="submit" className="button" disabled={submitting}>
              {submitting ? "Placing order..." : "Place order"}
            </button>
            <Link href="/orders" className="button button--quiet">
              Cancel
            </Link>
          </div>
        </div>
      </div>

      <aside className="panel preview" aria-label="Order summary">
        <div className="panel__head">
          <h2>Summary</h2>
        </div>
        <div className="panel__body">
          <MailboxBoardPreview count={previewCount} />
          <p className="muted" style={{ margin: "16px 0 0" }}>
            {pluralize(previewCount, "mailbox", "mailboxes")} on {PROVIDER_LABEL[provider]}
            {domain.trim() ? ` for ${domain.trim().toLowerCase()}` : ""}. They&apos;re set up in the background, and
            you can watch each one come online.
          </p>
        </div>
      </aside>
    </form>
  );
}
