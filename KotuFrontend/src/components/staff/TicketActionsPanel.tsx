import { CheckCircle2, CreditCard, XCircle } from "lucide-react";
import { CourierRatesResponse, StaffRole, Ticket } from "@/types";
import { formatPaise } from "@/utils/format";
import { CourierRatesPanel } from "./CourierRatesPanel";

interface TicketActionsPanelProps {
  ticket: Ticket;
  role?: StaffRole;
  busy: boolean;
  rejectNote: string;
  onRejectNoteChange: (val: string) => void;
  onTransition: (
    to: "WAREHOUSE_PENDING" | "REJECTED" | "TO_BE_REFUNDED",
    note?: string
  ) => void;
  rates: CourierRatesResponse | null;
  loadingRates: boolean;
  onFetchRates: () => void;
  onRefund: () => void;
}

export function TicketActionsPanel({
  ticket,
  role,
  busy,
  rejectNote,
  onRejectNoteChange,
  onTransition,
  rates,
  loadingRates,
  onFetchRates,
  onRefund,
}: TicketActionsPanelProps) {
  const canSupportApprove =
    ticket.status === "LODGED" && (role === "SUPPORT" || role === "ADMIN");
  const canWarehouseVerify =
    ticket.status === "WAREHOUSE_PENDING" &&
    (role === "WAREHOUSE" || role === "ADMIN");
  const canFetchRates = ticket.status === "WAREHOUSE_PENDING";
  const canRefund = ticket.status === "TO_BE_REFUNDED" && role === "ADMIN";

  const hasAnyAction = canSupportApprove || canFetchRates || canRefund;

  if (!hasAnyAction) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-[#0F2A44]">
          Workflow Actions
        </h2>
        <p className="mt-1.5 text-xs text-slate-500">
          {ticket.status === "CLOSED"
            ? "This return is closed and refunded."
            : ticket.status === "REJECTED"
              ? "This return was rejected."
              : `No actions available for role ${role || "STAFF"} in status ${ticket.status}.`}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {canSupportApprove && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-semibold text-[#0F2A44]">
            Support Review
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => onTransition("WAREHOUSE_PENDING")}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1E3A5F] disabled:opacity-50 min-h-[44px]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Approve to Warehouse</span>
          </button>

          <div className="border-t border-slate-100 pt-3 space-y-2">
            <label
              htmlFor="reject-note"
              className="block text-xs font-medium text-slate-700"
            >
              Rejection Note (required to reject)
            </label>
            <input
              id="reject-note"
              type="text"
              value={rejectNote}
              onChange={(e) => onRejectNoteChange(e.target.value)}
              placeholder="Reason for rejection"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => onTransition("REJECTED", rejectNote)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50 min-h-[44px]"
            >
              <XCircle className="h-4 w-4 shrink-0" />
              <span>Reject Ticket</span>
            </button>
          </div>
        </section>
      )}

      {canFetchRates && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-3.5">
          <CourierRatesPanel
            rates={rates}
            loading={loadingRates}
            onFetch={onFetchRates}
          />
          {canWarehouseVerify ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onTransition("TO_BE_REFUNDED")}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1E3A5F] disabled:opacity-50 min-h-[44px]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Mark Inspected &amp; Ready for Refund</span>
            </button>
          ) : (
            <p className="text-xs text-slate-500">
              View-only for {role || "STAFF"}: Warehouse or Admin marks inspection complete.
            </p>
          )}
        </section>
      )}

      {canRefund && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-semibold text-[#0F2A44]">
            Admin Refund Payout
          </h2>
          <p className="text-xs text-slate-600">
            Issues an exactly-once Razorpay refund of{" "}
            <strong className="tabular-nums">
              {formatPaise(ticket.refund.amount_paise)}
            </strong>{" "}
            and closes this ticket.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={onRefund}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50 min-h-[46px]"
          >
            <CreditCard className="h-4 w-4 shrink-0" />
            <span>
              {busy
                ? "Processing Refund…"
                : `Issue ${formatPaise(ticket.refund.amount_paise)} Refund`}
            </span>
          </button>
        </section>
      )}
    </div>
  );
}
