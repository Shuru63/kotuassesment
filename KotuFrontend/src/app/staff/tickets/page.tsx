"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { AppShell } from "@/components/common/AppShell";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ApiError } from "@/services/http";
import { staffService } from "@/services/staff";
import { Ticket, TicketStatus } from "@/types";
import { formatPaise, formatShortDate } from "@/utils/format";

const STATUS_OPTIONS: { value: "" | TicketStatus; label: string }[] = [
  { value: "", label: "All" },
  { value: "LODGED", label: "Lodged" },
  { value: "WAREHOUSE_PENDING", label: "Warehouse" },
  { value: "TO_BE_REFUNDED", label: "To Refund" },
  { value: "CLOSED", label: "Closed" },
  { value: "REJECTED", label: "Rejected" },
];

export default function StaffTicketsPage() {
  const router = useRouter();
  const { session } = useAuthSession("STAFF");
  const [status, setStatus] = useState<"" | TicketStatus>("");
  const [queryInput, setQueryInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pageSize = 20;

  const loadTickets = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const res = await staffService.listTickets(session.token, {
        status: status || undefined,
        q: activeQuery || undefined,
        page,
        page_size: pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/staff/login");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Failed to load tickets.");
    } finally {
      setLoading(false);
    }
  }, [activeQuery, page, router, session, status]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <AppShell
      mode="STAFF"
      badge={session?.role}
      title="Return Tickets"
      subtitle="Review parent requests, compare courier rates, and process refunds."
    >
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setActiveQuery(queryInput.trim());
          }}
          className="flex w-full md:max-w-sm gap-2"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search #KOTU order or phone…"
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-[#0F2A44] focus:outline-none focus:ring-2 focus:ring-[#0F2A44]/20"
            />
          </div>
          <button
            type="submit"
            className="shrink-0 rounded-xl bg-[#0F2A44] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E3A5F] min-h-[42px]"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(opt.value);
              }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                status === opt.value
                  ? "bg-[#0F2A44] text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <LoadingCard count={3} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadTickets} />
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-12 text-center text-sm text-slate-500">
          No tickets match the current filters.
        </div>
      ) : (
        <>
          {/* Mobile & small tablet card list */}
          <div className="space-y-3 md:hidden">
            {items.map((t) => (
              <Link
                key={t.id}
                href={`/staff/tickets/${t.id}`}
                className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-[#0F2A44]/40 transition"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-[#0F2A44] break-words">
                      #{t.id} · {t.order_name || `Order ${t.order_id}`}
                    </span>
                    <p className="mt-0.5 text-xs text-slate-500 break-all">
                      {t.customer_phone} · {t.reason.replace("_", " ")}
                    </p>
                  </div>
                  <StatusBadge status={t.status} />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-xs text-slate-600">
                  <span>{formatShortDate(t.created_at)}</span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">
                    {formatPaise(t.refund.amount_paise)}
                  </span>
                </div>
              </Link>
            ))}
          </div>

          {/* Tablet & Laptop table view */}
          <div className="hidden md:block overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Ticket</th>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3 text-right">Refund</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => router.push(`/staff/tickets/${t.id}`)}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="px-4 py-3.5 font-bold text-[#0F2A44] tabular-nums">
                        #{t.id}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-900">
                        {t.order_name || `Order ${t.order_id}`}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                        {t.customer_phone}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        {t.reason.replace("_", " ")}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums">
                        {formatPaise(t.refund.amount_paise)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={t.status} />
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs text-slate-500 whitespace-nowrap">
                        {formatShortDate(t.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="tabular-nums">
              Page {page} of {totalPages} ({total} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold hover:bg-slate-50 disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}
