"use client";

import { useCallback, useRef, useState } from "react";
import { ApiError } from "./api";
import { createOrderRequest, keyForAttempt, type KeyedAttempt } from "./create-order";
import type { CreateOrderInput, OrderDetail } from "./types";

type State = { submitting: boolean; error: ApiError | null };

export function useCreateOrder() {
  const [state, setState] = useState<State>({ submitting: false, error: null });
  const attemptRef = useRef<KeyedAttempt | null>(null);
  const inFlightRef = useRef(false);

  const submit = useCallback(async (input: CreateOrderInput): Promise<OrderDetail | null> => {
    // A second click while the first request is still out is simply ignored.
    if (inFlightRef.current) return null;
    inFlightRef.current = true;
    attemptRef.current = keyForAttempt(attemptRef.current, input);
    setState({ submitting: true, error: null });
    try {
      return await createOrderRequest(input, attemptRef.current.key);
    } catch (error) {
      setState({
        submitting: false,
        error: error instanceof ApiError ? error : new ApiError(0, "UNKNOWN", "Something went wrong. Try again."),
      });
      return null;
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  return { ...state, submit };
}
