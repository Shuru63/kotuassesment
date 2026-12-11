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

  return (
    <div className="space-y-4">
      {canSupportApprove && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <h2 className="text-sm font-semibold text-[#0F2A44]">
            Support Review
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => onTransition("WAREHOUSE_PENDING")}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1E3A5F] disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            Approve to Warehouse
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
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => onTransition("REJECTED", rejectNote)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              Reject Ticket
            </button>
          </div>
        </section>
      )}

      {canFetchRates && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <CourierRatesPanel
            rates={rates}
            loading={loadingRates}
            onFetch={onFetchRates}
          />
          {canWarehouseVerify && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onTransition("TO_BE_REFUNDED")}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1E3A5F] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              Mark Inspected &amp; Ready for Refund
            </button>
          )}
        </section>
      )}

      {canRefund && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <h2 className="text-sm font-semibold text-[#0F2A44]">
            Admin Refund Payout
          </h2>
          <p className="text-xs text-slate-600">
            Issues an exactly-once Razorpay refund of{" "}
            <strong>{formatPaise(ticket.refund.amount_paise)}</strong> and
            closes this ticket.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={onRefund}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CreditCard className="h-4 w-4" />
            {busy
              ? "Processing Refund…"
              : `Issue ${formatPaise(ticket.refund.amount_paise)} Refund`}
          </button>
        </section>
      )}
    </div>
  );
}
