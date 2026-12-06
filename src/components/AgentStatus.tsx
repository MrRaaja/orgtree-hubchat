// What an agent session is doing now (docs/status.md), under its name in the chat list and the chat header.
import type { Contact } from "../api";
import { statusLook, statusOf, statusTitle, type AgentStatus as Status } from "../lib/agentstatus";
import { useNow } from "./ui";

function Line({ s, className }: { s: Status; className: string }) {
  const now = useNow(true, 30_000);
  const look = statusLook(s, now);
  return (
    <span className={className + " astatus " + look} title={statusTitle(s, now)}>
      {look === "working" ? <span className="astatus-dot" role="img" aria-label="working" /> : null}
      <span className="astatus-t" dir="auto">{s.text}</span>
    </span>
  );
}

/** The contact's status, or nothing (a person, or no status). */
export function AgentStatusLine({ c, className = "" }: { c: Contact | undefined; className?: string }) {
  const s = statusOf(c);
  return s ? <Line s={s} className={className} /> : null;
}
