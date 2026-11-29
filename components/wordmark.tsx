import Link from "next/link";

// A tiny mailbox board: the same four status colors the app uses everywhere.
export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="wordmark">
      <span className="wordmark__glyph" aria-hidden="true">
        <span style={{ background: "var(--active)" }} />
        <span style={{ background: "var(--active)" }} />
        <span style={{ background: "var(--provisioning)" }} />
        <span style={{ background: "var(--line-strong)" }} />
      </span>
      Mailbox Orders
    </Link>
  );
}
