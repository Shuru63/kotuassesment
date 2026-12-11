import { CheckCircle2, Circle, XCircle } from "lucide-react";
import { Ticket, TicketStatus } from "@/types";

const STEPS: { key: TicketStatus; label: string; desc: string }[] = [
  { key: "LODGED", label: "Return Lodged", desc: "Awaiting support review" },
  {
    key: "WAREHOUSE_PENDING",
    label: "Warehouse Review",
    desc: "Pickup & quality check at Faridabad",
  },
  {
    key: "TO_BE_REFUNDED",
    label: "Approved for Refund",
    desc: "Queued for Razorpay payout",
  },
  { key: "CLOSED", label: "Refunded & Closed", desc: "Refund sent via Razorpay" },
];

const STATUS_INDEX: Record<TicketStatus, number> = {
  LODGED: 0,
  WAREHOUSE_PENDING: 1,
  TO_BE_REFUNDED: 2,
  CLOSED: 3,
  REJECTED: -1,
};

export function StatusTimeline({ ticket }: { ticket: Ticket }) {
  if (ticket.status === "REJECTED") {
    return (
      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
        <XCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
        <div>
          <p className="font-semibold">Return request rejected</p>
          {ticket.transition_note && (
            <p className="mt-0.5 text-rose-800">
              Staff note: {ticket.transition_note}
            </p>
          )}
        </div>
      </div>
    );
  }

  const currentIdx = STATUS_INDEX[ticket.status];

  return (
    <ol className="mt-4 space-y-3 border-t border-slate-100 pt-4">
      {STEPS.map((step, idx) => {
        const done = idx <= currentIdx;
        const active = idx === currentIdx;
        return (
          <li key={step.key} className="flex items-start gap-3">
            {done ? (
              <CheckCircle2
                className={`h-5 w-5 shrink-0 mt-0.5 ${
                  active ? "text-amber-500" : "text-emerald-600"
                }`}
              />
            ) : (
              <Circle className="h-5 w-5 shrink-0 mt-0.5 text-slate-300" />
            )}
            <div>
              <p
                className={`text-sm font-semibold ${
                  done ? "text-slate-900" : "text-slate-400"
                }`}
              >
                {step.label}
              </p>
              <p className="text-xs text-slate-500">{step.desc}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
