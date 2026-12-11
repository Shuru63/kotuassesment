"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Circle,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { GstBreakdownCard } from "@/components/GstBreakdownCard";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, api, getStoredSession } from "@/lib/api";
import { Ticket, TicketStatus } from "@/lib/types";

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

export default function TicketTrackingPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTicket = useCallback(
    async (isRefresh = false) => {
      const session = getStoredSession();
      if (!session || session.mode !== "CUSTOMER") {
        router.replace("/login");
        return;
      }
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await api.getTicket(session.token, params.id);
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
    [params.id, router]
  );

  useEffect(() => {
    fetchTicket();
  }, [fetchTicket]);

  const currentIdx = ticket ? STATUS_INDEX[ticket.status] : -1;

  return (
    <AppShell
      mode="CUSTOMER"
      title={ticket ? `Return #${ticket.id}` : "Return Status"}
      subtitle={
        ticket ? `${ticket.order_name || `Order #${ticket.order_id}`}` : undefined
      }
    >
      <div className="mb-4 flex items-center justify-between gap-2">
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="h-52 rounded-2xl border border-slate-200 bg-white animate-pulse" />
      ) : error || !ticket ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <p className="font-semibold">{error || "Ticket not found"}</p>
              <button
                type="button"
                onClick={() => fetchTicket()}
                className="mt-2 text-xs font-semibold underline"
              >
                Try again
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4 pb-8">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs text-slate-500">Current Status</p>
                <p className="mt-0.5 text-sm font-bold text-[#0F2A44]">
                  Reason: {ticket.reason.replace("_", " ")}
                </p>
              </div>
              <StatusBadge status={ticket.status} />
            </div>

            {ticket.status === "REJECTED" ? (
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
            ) : (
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
            )}

            {ticket.refund_id && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
                <span className="font-semibold">Razorpay Refund ID:</span>{" "}
                <code className="font-mono">{ticket.refund_id}</code>
              </div>
            )}
          </section>

          <GstBreakdownCard
            totalPaise={ticket.refund.amount_paise}
            lines={ticket.refund.lines}
          />
        </div>
      )}
    </AppShell>
  );
}
