"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/common/AppShell";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { GstBreakdownCard } from "@/components/returns/GstBreakdownCard";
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

  return (
    <AppShell
      mode="STAFF"
      badge={session?.role}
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
        <LoadingCard count={2} />
      ) : error || !ticket ? (
        <ErrorBanner
          title="Ticket unavailable"
          message={error || "Ticket not found"}
          onRetry={loadTicket}
        />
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
            {actionError && <ErrorBanner title="Action error" message={actionError} />}
            <TicketActionsPanel
              ticket={ticket}
              role={session?.role}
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
