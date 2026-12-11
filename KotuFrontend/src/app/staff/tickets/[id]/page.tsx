"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Truck,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { GstBreakdownCard } from "@/components/GstBreakdownCard";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, api, createUuid, getStoredSession } from "@/lib/api";
import { formatPaise } from "@/lib/gst";
import { CourierRatesResponse, StaffRole, Ticket } from "@/lib/types";

export default function StaffTicketDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [role, setRole] = useState<StaffRole | undefined>(undefined);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [rejectNote, setRejectNote] = useState("");
  const [rates, setRates] = useState<CourierRatesResponse | null>(null);
  const [loadingRates, setLoadingRates] = useState(false);

  const refundIdempotencyRef = useRef<string>(createUuid());

  const loadTicket = useCallback(async () => {
    const session = getStoredSession();
    if (!session || session.mode !== "STAFF") {
      router.replace("/staff/login");
      return;
    }
    setRole(session.role);
    setLoading(true);
    setError(null);
    try {
      const t = await api.getTicket(session.token, params.id);
      setTicket(t);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/staff/login");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Failed to load ticket.");
    } finally {
      setLoading(false);
    }
  }, [params.id, router]);

  useEffect(() => {
    loadTicket();
  }, [loadTicket]);

  const handleTransition = async (
    to: "WAREHOUSE_PENDING" | "REJECTED" | "TO_BE_REFUNDED",
    note?: string
  ) => {
    if (!ticket || busy) return;
    const session = getStoredSession();
    if (!session) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await api.transitionTicket(session.token, ticket.id, to, note);
      setTicket(updated);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Transition failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleFetchRates = async () => {
    if (!ticket || loadingRates) return;
    const session = getStoredSession();
    if (!session) return;
    setLoadingRates(true);
    setActionError(null);
    try {
      const res = await api.getCourierRates(session.token, ticket.id);
      setRates(res);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not fetch courier rates."
      );
    } finally {
      setLoadingRates(false);
    }
  };

  const handleRefund = async () => {
    if (!ticket || busy) return;
    const session = getStoredSession();
    if (!session) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await api.issueRefund(
        session.token,
        ticket.id,
        refundIdempotencyRef.current
      );
      setTicket(updated);
    } catch (err) {
      // Allow retrying on 502 REFUND_FAILED with a fresh key
      if (err instanceof ApiError && err.code === "REFUND_FAILED") {
        refundIdempotencyRef.current = createUuid();
      }
      setActionError(err instanceof ApiError ? err.message : "Refund failed.");
    } finally {
      setBusy(false);
    }
  };

  const canSupportApprove =
    ticket?.status === "LODGED" && (role === "SUPPORT" || role === "ADMIN");
  const canWarehouseVerify =
    ticket?.status === "WAREHOUSE_PENDING" &&
    (role === "WAREHOUSE" || role === "ADMIN");
  const canFetchRates = ticket?.status === "WAREHOUSE_PENDING";
  const canRefund = ticket?.status === "TO_BE_REFUNDED" && role === "ADMIN";

  return (
    <AppShell
      mode="STAFF"
      badge={role}
      wide
      title={ticket ? `Ticket #${ticket.id}` : "Ticket Details"}
      subtitle={
        ticket
          ? `${ticket.order_name || `Order #${ticket.order_id}`} · ${
              ticket.customer_phone || ""
            }`
          : undefined
      }
    >
      <Link
        href="/staff/tickets"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2A44] hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to queue
      </Link>

      {loading ? (
        <div className="h-48 rounded-2xl border border-slate-200 bg-white animate-pulse" />
      ) : error || !ticket ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold">{error || "Ticket not found"}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 pb-8">
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Status
                </span>
                <StatusBadge status={ticket.status} />
              </div>
              <dl className="mt-3 space-y-1.5 text-xs text-slate-600">
                <div className="flex justify-between">
                  <dt>Reason</dt>
                  <dd className="font-semibold text-slate-900">{ticket.reason}</dd>
                </div>
                {ticket.note && (
                  <div className="flex justify-between gap-4">
                    <dt>Parent Note</dt>
                    <dd className="text-right text-slate-900">{ticket.note}</dd>
                  </div>
                )}
                {ticket.shipping_address && (
                  <div className="flex justify-between">
                    <dt>Pickup Location</dt>
                    <dd className="font-medium text-slate-900">
                      {ticket.shipping_address.city || ""}{" "}
                      {ticket.shipping_address.province_code}{" "}
                      {ticket.shipping_address.zip}
                    </dd>
                  </div>
                )}
                {ticket.refund_id && (
                  <div className="flex justify-between">
                    <dt>Razorpay Refund ID</dt>
                    <dd className="font-mono font-semibold text-emerald-700">
                      {ticket.refund_id}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            <GstBreakdownCard
              totalPaise={ticket.refund.amount_paise}
              lines={ticket.refund.lines}
            />
          </div>

          <div className="space-y-4">
            {actionError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-800"
              >
                {actionError}
              </div>
            )}

            {canSupportApprove && (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
                <h2 className="text-sm font-semibold text-[#0F2A44]">
                  Support Review
                </h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTransition("WAREHOUSE_PENDING")}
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
                    onChange={(e) => setRejectNote(e.target.value)}
                    placeholder="Reason for rejection"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition("REJECTED", rejectNote)}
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
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#0F2A44]">
                    Courier Rate Comparison
                  </h2>
                  <button
                    type="button"
                    disabled={loadingRates}
                    onClick={handleFetchRates}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0F2A44] hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    {loadingRates ? "Comparing…" : "Compare Couriers"}
                  </button>
                </div>

                {rates && (
                  <div className="space-y-2">
                    {rates.rates.map((r, idx) => (
                      <div
                        key={r.courier}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs ${
                          idx === 0
                            ? "border-emerald-300 bg-emerald-50"
                            : "border-slate-200 bg-slate-50"
                        }`}
                      >
                        <div>
                          <span className="font-bold text-slate-900">
                            {r.courier}
                          </span>
                          <span className="ml-2 text-slate-600">
                            ETA {r.eta_days}d
                          </span>
                          {idx === 0 && (
                            <span className="ml-2 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Cheapest
                            </span>
                          )}
                        </div>
                        <span className="font-bold text-slate-900">
                          {formatPaise(r.rate_paise)}
                        </span>
                      </div>
                    ))}
                    {rates.unavailable.map((u) => (
                      <div
                        key={u.courier}
                        className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                      >
                        <span className="font-semibold">{u.courier}</span>
                        <span>Unavailable ({u.reason})</span>
                      </div>
                    ))}
                  </div>
                )}

                {canWarehouseVerify && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition("TO_BE_REFUNDED")}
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
                  onClick={handleRefund}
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
        </div>
      )}
    </AppShell>
  );
}
