"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, MapPin, Package } from "lucide-react";
import { AppShell } from "@/components/common/AppShell";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { GstBreakdownCard } from "@/components/returns/GstBreakdownCard";
import { StatusTimeline } from "@/components/returns/StatusTimeline";
import { AuditHistoryCard } from "@/components/staff/AuditHistoryCard";
import { ReturnedItemsCard } from "@/components/staff/ReturnedItemsCard";
import { TicketActionsPanel } from "@/components/staff/TicketActionsPanel";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ApiError } from "@/services/http";
import { staffService } from "@/services/staff";
import { ticketService } from "@/services/tickets";
import { CourierRatesResponse, Ticket } from "@/types";
import { createUuid } from "@/utils/format";

export default function StaffTicketDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuthSession("STAFF");
  const role = session?.role;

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
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const t = await ticketService.getTicket(session.token, params.id);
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
  }, [params.id, router, session]);

  useEffect(() => {
    loadTicket();
  }, [loadTicket]);

  const lineTitles = useMemo(() => {
    const map: Record<number, string> = {};
    if (ticket?.line_items) {
      for (const ln of ticket.line_items) {
        map[ln.line_item_id] = ln.title;
      }
    }
    return map;
  }, [ticket]);

  const handleTransition = async (
    to: "WAREHOUSE_PENDING" | "REJECTED" | "TO_BE_REFUNDED",
    note?: string
  ) => {
    if (!ticket || !session || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await staffService.transitionTicket(
        session.token,
        ticket.id,
        to,
        note
      );
      setTicket(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/staff/login");
        return;
      }
      setActionError(err instanceof ApiError ? err.message : "Transition failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleFetchRates = async () => {
    if (!ticket || !session || loadingRates) return;
    setLoadingRates(true);
    setActionError(null);
    try {
      const res = await staffService.getCourierRates(session.token, ticket.id);
      setRates(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/staff/login");
        return;
      }
      setActionError(
        err instanceof ApiError ? err.message : "Could not fetch courier rates."
      );
    } finally {
      setLoadingRates(false);
    }
  };

  const handleRefund = async () => {
    if (!ticket || !session || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await staffService.issueRefund(
        session.token,
        ticket.id,
        refundIdempotencyRef.current
      );
      setTicket(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/staff/login");
        return;
      }
      if (err instanceof ApiError && err.code === "REFUND_FAILED") {
        refundIdempotencyRef.current = createUuid();
      }
      setActionError(err instanceof ApiError ? err.message : "Refund failed.");
    } finally {
      setBusy(false);
    }
  };

  const roleSubtitle =
    role === "WAREHOUSE"
      ? "Warehouse QC & Pickup Logistics"
      : role === "ADMIN"
        ? "Admin Finance & Full Audit View"
        : "Support Triage View";

  return (
    <AppShell
      mode="STAFF"
      badge={role}
      userLabel={session?.label}
      title={ticket ? `Ticket #${ticket.id}` : "Ticket Details"}
      subtitle={
        ticket
          ? `${ticket.order_name || `Order #${ticket.order_id}`} · ${roleSubtitle}`
          : undefined
      }
      action={
        <Link
          href="/staff/tickets"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2A44] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to queue
        </Link>
      }
    >
      {loading ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7"><LoadingCard count={2} /></div>
          <div className="lg:col-span-5"><LoadingCard count={1} /></div>
        </div>
      ) : error || !ticket ? (
        <ErrorBanner
          title="Ticket unavailable"
          message={error || "Ticket not found"}
          onRetry={loadTicket}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12 pb-8 items-start">
          <div className="lg:col-span-7 space-y-4">
            {/* Warehouse highlights pickup logistics at the top */}
            {role === "WAREHOUSE" && ticket.shipping_address && (
              <section className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 sm:p-5">
                <h2 className="text-sm font-semibold text-teal-950">
                  Pickup &amp; Parcel Specifications
                </h2>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="flex items-start gap-2 rounded-xl bg-white p-3 border border-teal-100">
                    <MapPin className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-slate-500">Pickup Address</p>
                      <p className="font-semibold text-slate-900">
                        {ticket.shipping_address.city || ""}{" "}
                        {ticket.shipping_address.province_code}{" "}
                        {ticket.shipping_address.zip}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Deliver to: Faridabad Warehouse (121001)
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 rounded-xl bg-white p-3 border border-teal-100">
                    <Package className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-slate-500">Parcel Weight</p>
                      <p className="font-semibold text-slate-900 tabular-nums">
                        {ticket.package_weight_grams ??
                          500 *
                            ticket.items.reduce(
                              (s, i) => s + i.quantity,
                              0
                            )}{" "}
                        grams
                      </p>
                      <p className="text-[11px] text-slate-500">
                        500g ×{" "}
                        {ticket.total_units ??
                          ticket.items.reduce((s, i) => s + i.quantity, 0)}{" "}
                        unit(s)
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Ticket Summary
                </span>
                <StatusBadge status={ticket.status} />
              </div>
              <dl className="mt-3 space-y-2 text-xs text-slate-600">
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>Customer Phone</dt>
                  <dd className="font-mono font-semibold text-slate-900">
                    {ticket.customer_phone}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>Reason</dt>
                  <dd className="font-semibold text-slate-900">{ticket.reason}</dd>
                </div>
                {ticket.note && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt>Parent Note</dt>
                    <dd className="text-right text-slate-900 break-words">
                      {ticket.note}
                    </dd>
                  </div>
                )}
                {ticket.shipping_address && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt>Pickup Location</dt>
                    <dd className="font-medium text-slate-900">
                      {ticket.shipping_address.city || ""}{" "}
                      {ticket.shipping_address.province_code}{" "}
                      {ticket.shipping_address.zip}
                    </dd>
                  </div>
                )}
                {ticket.refund_id && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt>Razorpay Refund ID</dt>
                    <dd className="font-mono font-semibold text-emerald-700 break-all">
                      {ticket.refund_id}
                    </dd>
                  </div>
                )}
              </dl>

              <StatusTimeline ticket={ticket} />
            </section>

            <ReturnedItemsCard ticket={ticket} />

            {/* Admin and Support see GST financial breakdown; Warehouse focuses on QC & logistics */}
            {role !== "WAREHOUSE" && (
              <GstBreakdownCard
                totalPaise={ticket.refund.amount_paise}
                lines={ticket.refund.lines}
                lineTitles={lineTitles}
              />
            )}

            {ticket.status_history && ticket.status_history.length > 0 && (
              <AuditHistoryCard history={ticket.status_history} />
            )}
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
            {actionError && <ErrorBanner title="Action error" message={actionError} />}
            <TicketActionsPanel
              ticket={ticket}
              role={role}
              busy={busy}
              rejectNote={rejectNote}
              onRejectNoteChange={setRejectNote}
              onTransition={handleTransition}
              rates={rates}
              loadingRates={loadingRates}
              onFetchRates={handleFetchRates}
              onRefund={handleRefund}
            />
          </div>
        </div>
      )}
    </AppShell>
  );
}
