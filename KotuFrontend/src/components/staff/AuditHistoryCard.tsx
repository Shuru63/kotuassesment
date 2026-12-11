import { TicketAuditEntry } from "@/types";

export function AuditHistoryCard({ history }: { history: TicketAuditEntry[] }) {
  if (!history || history.length === 0) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <h2 className="text-sm font-semibold text-[#0F2A44]">
        Audit Log &amp; Role Transitions
      </h2>
      <ol className="mt-3 space-y-2.5">
        {history.map((entry, idx) => (
          <li
            key={`${entry.created_at}-${idx}`}
            className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#0F2A44]">
                {entry.from_status ? `${entry.from_status} → ` : ""}
                {entry.to_status}
              </span>
              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                {entry.actor_role}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 break-all">
              By {entry.actor_id} ·{" "}
              {new Date(entry.created_at).toLocaleString("en-IN", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
            {entry.note && (
              <p className="mt-1 text-[11px] text-slate-700 break-words">
                Note: {entry.note}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
