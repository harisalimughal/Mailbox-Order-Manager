import { SessionStatus } from "./session-status";

// Placeholder until the Phase 4 dashboards; middleware already sends logged-out visitors to /login.
export default function HomePage() {
  return (
    <main style={{ maxWidth: 560, margin: "80px auto", padding: "0 16px", fontFamily: "system-ui, sans-serif" }}>
      <h1>Mailbox Order Manager</h1>
      <SessionStatus />
    </main>
  );
}
