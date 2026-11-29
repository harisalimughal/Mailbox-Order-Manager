"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect } from "react";
import { PROVIDER_LABEL, STATUS_LABEL } from "@/lib/client/format";
import type { OrderPage, OrderStatus, Provider } from "@/lib/client/types";
import { isInFlight } from "@/lib/client/types";
import { usePolledQuery } from "@/lib/client/use-polled-query";
import { useRetryOrder } from "@/lib/client/use-retry-order";
import { OrdersTable } from "@/components/orders-table";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState, Notice } from "@/components/states";

const STATUSES: OrderStatus[] = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"];
const PROVIDERS: Provider[] = ["GOOGLE", "MICROSOFT"];
const PAGE_SIZE = 10;

function pick<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
  return allowed.find((v) => v === value);
}

export function OrderListView({ mode }: { mode: "customer" | "admin" }) {
  const isAdmin = mode === "admin";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const status = isAdmin ? pick(searchParams.get("status"), STATUSES) : undefined;
  const provider = isAdmin ? pick(searchParams.get("provider"), PROVIDERS) : undefined;

  const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (status) query.set("status", status);
  if (provider) query.set("provider", provider);

  const { data, error, loading, refresh } = usePolledQuery<OrderPage>(`/api/orders?${query}`, {
    intervalMs: 3000,
    shouldPoll: (result) => result.items.some((order) => isInFlight(order.status)),
  });
  const { retry, pendingId, error: retryError } = useRetryOrder(refresh);

  // Filters live in the URL so refresh, back and shared links keep them.
  const updateParams = useCallback(
    (changes: Record<string, string | undefined>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  // A page past the end (old link, or orders gone after filtering) jumps to the last real
  // page instead of claiming there are no orders.
  const pastTheEnd = Boolean(data && data.items.length === 0 && data.total > 0 && page > data.totalPages);
  useEffect(() => {
    if (pastTheEnd && data) updateParams({ page: data.totalPages > 1 ? String(data.totalPages) : undefined });
  }, [pastTheEnd, data, updateParams]);

  const filtered = Boolean(status || provider);
  const detailHref = (id: string) => (isAdmin ? `/admin/orders/${id}` : `/orders/${id}`);
  const inFlight = data?.items.some((order) => isInFlight(order.status)) ?? false;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{isAdmin ? "All orders" : "Your orders"}</h1>
          <p>
            {isAdmin
              ? "Every customer's orders. Retry an order once provisioning has failed."
              : "Mailboxes you've ordered and how far along they are."}
          </p>
        </div>
        {!isAdmin && (
          <Link href="/orders/new" className="button">
            New order
          </Link>
        )}
      </div>

      {retryError && <Notice tone="error">{retryError.message}</Notice>}

      <section className="panel" aria-label="Orders">
        {isAdmin && (
          <div className="filters">
            <div className="field">
              <span className="field__label" id="status-filter">
                Status
              </span>
              <div className="segmented" role="group" aria-labelledby="status-filter">
                <button type="button" aria-pressed={!status} onClick={() => updateParams({ status: undefined, page: undefined })}>
                  All
                </button>
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={status === s}
                    onClick={() => updateParams({ status: s, page: undefined })}
                  >
                    {STATUS_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              <span className="field__label">Provider</span>
              <select
                className="select"
                value={provider ?? ""}
                onChange={(e) => updateParams({ provider: e.target.value || undefined, page: undefined })}
              >
                <option value="">All providers</option>
                {PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {PROVIDER_LABEL[p]}
                  </option>
                ))}
              </select>
            </label>
            {filtered && (
              <button
                type="button"
                className="button button--quiet button--small filters__clear"
                onClick={() => updateParams({ status: undefined, provider: undefined, page: undefined })}
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {error && !data ? (
          <ErrorState message={error.message} onRetry={refresh} />
        ) : !data || pastTheEnd ? (
          <p className="state muted" role="status">
            Loading orders...
          </p>
        ) : data.items.length === 0 ? (
          filtered ? (
            <EmptyState
              title="No orders match these filters"
              action={
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => updateParams({ status: undefined, provider: undefined, page: undefined })}
                >
                  Clear filters
                </button>
              }
            />
          ) : isAdmin ? (
            <EmptyState title="No orders yet">Orders show up here as soon as a customer places one.</EmptyState>
          ) : (
            <EmptyState
              title="No orders yet"
              action={
                <Link href="/orders/new" className="button">
                  Place your first order
                </Link>
              }
            >
              Order mailboxes for a domain and watch them get set up here.
            </EmptyState>
          )
        ) : (
          <>
            <OrdersTable
              orders={data.items}
              detailHref={detailHref}
              showCustomer={isAdmin}
              renderRetry={
                isAdmin
                  ? (order) => (
                      <button
                        type="button"
                        className="button button--quiet button--small"
                        onClick={() => retry(order.id)}
                        disabled={pendingId === order.id}
                      >
                        {pendingId === order.id ? "Retrying..." : "Retry"}
                      </button>
                    )
                  : undefined
              }
            />
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              totalPages={data.totalPages}
              onPageChange={(next) => updateParams({ page: next > 1 ? String(next) : undefined })}
            />
          </>
        )}
      </section>

      <p className="updating" aria-live="polite">
        {loading && data ? "Updating..." : inFlight ? "Orders in progress update automatically." : " "}
      </p>
    </>
  );
}
