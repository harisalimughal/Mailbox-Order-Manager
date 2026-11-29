export type WorkerSettings = {
  pollIntervalMs: number;
  leaseMs: number;
  mailboxConcurrency: number;
  failureRate: number;
};

function numberFromEnv(name: string, fallback: number, min: number, max = Number.POSITIVE_INFINITY): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number between ${min} and ${max}, got "${raw}"`);
  }
  return value;
}

export function loadWorkerSettings(): WorkerSettings {
  return {
    pollIntervalMs: numberFromEnv("WORKER_POLL_INTERVAL_MS", 2000, 100),
    leaseMs: numberFromEnv("WORKER_LEASE_MS", 30_000, 1000),
    mailboxConcurrency: numberFromEnv("WORKER_MAILBOX_CONCURRENCY", 5, 1, 50),
    failureRate: numberFromEnv("PROVIDER_FAILURE_RATE", 0.2, 0, 1),
  };
}
