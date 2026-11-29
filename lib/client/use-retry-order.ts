"use client";

import { useCallback, useState } from "react";
import { apiFetch, ApiError } from "./api";

export function useRetryOrder(onRetried: () => void) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<{ orderId: string; message: string } | null>(null);

  const retry = useCallback(
    async (orderId: string) => {
      setPendingId(orderId);
      setError(null);
      try {
        await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/retry`, { method: "POST" });
        onRetried();
      } catch (err) {
        setError({ orderId, message: err instanceof ApiError ? err.message : "Retry failed. Try again." });
      } finally {
        setPendingId(null);
      }
    },
    [onRetried],
  );

  return { retry, pendingId, error };
}
