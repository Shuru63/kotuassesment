"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/common/AppShell";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { GstBreakdownCard } from "@/components/returns/GstBreakdownCard";
import { StatusTimeline } from "@/components/returns/StatusTimeline";
import { ReturnedItemsCard } from "@/components/staff/ReturnedItemsCard";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ApiError } from "@/services/http";
import { ticketService } from "@/services/tickets";
import { Ticket } from "@/types";

export default function TicketTrackingPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuthSession("CUSTOMER");
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTicket = useCallback(
    async (isRefresh = false) => {
      if (!session) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await ticketService.getTicket(session.token, params.id);
        setTicket(res);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(
          err instanceof ApiError ? err.message : "Failed to load return ticket."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [params.id, router, session]
  );

  useEffect(() => {
    fetchTicket();
  }, [fetchTicket]);

  const lineTitles = useMemo(() => {
    const map: Record<number, string> = {};
    if (ticket?.line_items) {
      for (const ln of ticket.line_items) {
        map[ln.line_item_id] = ln.title;
      }
    }
    return map;
  }, [ticket]);

  return (
    <AppShell
      mode="CUSTOMER"
      userLabel={session?.label}
      title={ticket ? `Return #${ticket.id}` : "Return Status"}
      subtitle={
        ticket ? `${ticket.order_name || `Order #${ticket.order_id}`}` : undefined
      }
      action={
        <div className="flex items-center gap-3">
          <Link
            href="/orders"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2A44] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to orders
          </Link>
          <button
            type="button"
            onClick={() => fetchTicket(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      }
    >
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7"><LoadingCard count={1} /></div>
          <div className="lg:col-span-5"><LoadingCard count={1} /></div>
        </div>
      ) : error || !ticket ? (
        <ErrorBanner
          title="Ticket unavailable"
          message={error || "Ticket not found"}
          onRetry={() => fetchTicket()}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-8 items-start">
          <div className="lg:col-span-7 space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">Current Status</p>
                  <p className="mt-0.5 text-sm font-bold text-[#0F2A44]">
                    Reason: {ticket.reason.replace("_", " ")}
                  </p>
                </div>
                <StatusBadge status={ticket.status} />
              </div>

              {ticket.note && (
                <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Your note:</span>{" "}
                  {ticket.note}
                </p>
              )}

              <StatusTimeline ticket={ticket} />

              {ticket.refund_id && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 break-all">
                  <span className="font-semibold">Razorpay Refund ID:</span>{" "}
                  <code className="font-mono">{ticket.refund_id}</code>
                </div>
              )}
            </section>

            <ReturnedItemsCard ticket={ticket} />
          </div>

          <div className="lg:col-span-5">
            <GstBreakdownCard
              totalPaise={ticket.refund.amount_paise}
              lines={ticket.refund.lines}
              lineTitles={lineTitles}
            />
          </div>
        </div>
      )}
    </AppShell>
  );
}
