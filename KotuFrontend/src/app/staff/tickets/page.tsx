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
import { formatPaise } from "@/utils/format";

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
      wide
      title="Return Tickets"
      subtitle="Review parent requests, compare courier rates, and process refunds."
    >
      <div className="mb-4 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setActiveQuery(queryInput.trim());
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search #KOTU order or phone…"
              className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-[#0F2A44] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#0F2A44] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E3A5F]"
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
                  ? "bg-[#0F2A44] text-white"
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
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No tickets match the current filters.
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {items.map((t) => (
              <Link
                key={t.id}
                href={`/staff/tickets/${t.id}`}
                className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-[#0F2A44]/40 transition"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-[#0F2A44]">
                      #{t.id} · {t.order_name || `Order ${t.order_id}`}
                    </span>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {t.customer_phone} · {t.reason.replace("_", " ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-bold text-slate-900">
                      {formatPaise(t.refund.amount_paise)}
                    </span>
                    <StatusBadge status={t.status} />
                  </div>
                </div>
              </Link>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page {page} of {totalPages} ({total} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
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
