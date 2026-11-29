"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, ApiError } from "./api";

type Options<T> = {
  intervalMs: number;
  // Keep polling only while this returns true for the latest data.
  shouldPoll: (data: T) => boolean;
};

export type PolledQuery<T> = {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  refresh: () => void;
};

// Simple polling: fetch now, then again every intervalMs while shouldPoll(data) holds.
// Pauses while the tab is hidden and resumes (with a fresh fetch) when it comes back.
export function usePolledQuery<T>(path: string, { intervalMs, shouldPoll }: Options<T>): PolledQuery<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const shouldPollRef = useRef(shouldPoll);
  shouldPollRef.current = shouldPoll;

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  // On a new path (next page, new filter) keep showing the old data until the new data lands.
  useEffect(() => {
    setLoading(true);
  }, [path]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function run() {
      try {
        const next = await apiFetch<T>(path, { signal: controller.signal });
        setData(next);
        setError(null);
        setLoading(false);
        if (shouldPollRef.current(next) && !document.hidden) timer = setTimeout(run, intervalMs);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof ApiError ? err : new ApiError(0, "UNKNOWN", "Something went wrong."));
        setLoading(false);
        // Transient failures keep polling so the page recovers on its own.
        if (err instanceof ApiError && err.retryable && !document.hidden) timer = setTimeout(run, intervalMs * 2);
      }
    }

    function onVisibility() {
      if (!document.hidden) {
        clearTimeout(timer);
        void run();
      }
    }

    void run();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [path, intervalMs, tick]);

  return { data, error, loading, refresh };
}
