"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Search,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/common/AppShell";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ApiError } from "@/services/http";
import { staffService } from "@/services/staff";
import { StaffRole, Ticket, TicketStatus } from "@/types";
import { formatPaise, formatShortDate } from "@/utils/format";

interface RoleWorkspaceConfig {
  title: string;
  subtitle: string;
  defaultStatus: "" | TicketStatus;
  actionableStatus: TicketStatus;
  actionHint: string;
}

const ROLE_WORKSPACES: Record<StaffRole, RoleWorkspaceConfig> = {
  SUPPORT: {
    title: "Support Review Queue",
    subtitle:
      "Review newly lodged parent returns and approve to Warehouse or reject with a note.",
    defaultStatus: "LODGED",
    actionableStatus: "LODGED",
    actionHint: "Needs Support Review",
  },
  WAREHOUSE: {
    title: "Warehouse Inspection Queue",
    subtitle:
      "Compare iThink & ShipDelight courier rates and mark inspected uniforms ready for refund.",
    defaultStatus: "WAREHOUSE_PENDING",
    actionableStatus: "WAREHOUSE_PENDING",
    actionHint: "Needs Warehouse Inspection",
  },
  ADMIN: {
    title: "Admin Refund Console",
    subtitle:
      "Issue exactly-once Razorpay refunds and oversee every return stage.",
    defaultStatus: "TO_BE_REFUNDED",
    actionableStatus: "TO_BE_REFUNDED",
    actionHint: "Ready for Refund Payout",
  },
};

const PIPELINE_STAGES: { value: "" | TicketStatus; label: string }[] = [
  { value: "", label: "All Tickets" },
  { value: "LODGED", label: "Lodged" },
  { value: "WAREHOUSE_PENDING", label: "Warehouse" },
  { value: "TO_BE_REFUNDED", label: "To Refund" },
  { value: "CLOSED", label: "Closed" },
  { value: "REJECTED", label: "Rejected" },
];

export default function StaffTicketsPage() {
  const router = useRouter();
  const { session } = useAuthSession("STAFF");

  const workspace = useMemo<RoleWorkspaceConfig>(() => {
    if (session?.role && ROLE_WORKSPACES[session.role]) {
      return ROLE_WORKSPACES[session.role];
    }
    return {
      title: "Return Tickets",
      subtitle: "Review parent requests, compare courier rates, and process refunds.",
      defaultStatus: "",
      actionableStatus: "LODGED",
      actionHint: "Action Needed",
    };
  }, [session?.role]);

  const [status, setStatus] = useState<"" | TicketStatus | null>(null);
  const [queryInput, setQueryInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<Ticket[]>([]);
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pageSize = 20;

  // Set role-specific default queue once session role is resolved
  useEffect(() => {
    if (session?.role && status === null) {
      setStatus(ROLE_WORKSPACES[session.role]?.defaultStatus ?? "");
    }
  }, [session?.role, status]);

  const activeStatus = status ?? "";

  const loadTickets = useCallback(async () => {
    if (!session || status === null) return;
    setLoading(true);
    setError(null);
    try {
      const [listRes, ...countRes] = await Promise.all([
        staffService.listTickets(session.token, {
          status: activeStatus || undefined,
          q: activeQuery || undefined,
          page,
          page_size: pageSize,
        }),
        ...PIPELINE_STAGES.map((st) =>
          staffService.listTickets(session.token, {
            status: st.value || undefined,
            page: 1,
            page_size: 1,
          })
        ),
      ]);

      setItems(listRes.items);
      setTotal(listRes.total);

      const nextCounts: Record<string, number> = {};
      PIPELINE_STAGES.forEach((st, idx) => {
        nextCounts[st.value || "ALL"] = countRes[idx]?.total ?? 0;
      });
      setStageCounts(nextCounts);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/staff/login");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Failed to load tickets.");
    } finally {
      setLoading(false);
    }
  }, [activeQuery, activeStatus, page, router, session, status]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const totalAllCount = stageCounts["ALL"] ?? 0;

  return (
    <AppShell
      mode="STAFF"
      badge={session?.role}
      userLabel={session?.label}
      title={workspace.title}
      subtitle={workspace.subtitle}
    >
      {/* Role-aware pipeline summary cards */}
      <div className="mb-5 grid grid-cols-2 xs:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {PIPELINE_STAGES.map((stage) => {
          const countKey = stage.value || "ALL";
          const count = stageCounts[countKey];
          const isSelected = activeStatus === stage.value;
          const isMyQueue =
            stage.value !== "" && stage.value === workspace.actionableStatus;
          return (
            <button
              key={stage.label}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(stage.value);
              }}
              className={`rounded-xl border p-3 text-left transition ${
                isSelected
                  ? "border-[#0F2A44] bg-[#0F2A44] text-white shadow-sm"
                  : isMyQueue
                    ? "border-amber-300 bg-amber-50/70 text-[#0F2A44] hover:bg-amber-50"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`text-[11px] font-semibold truncate ${
                    isSelected ? "text-amber-300" : "text-slate-500"
                  }`}
                >
                  {stage.label}
                </span>
                {isMyQueue && (
                  <Sparkles
                    className={`h-3 w-3 shrink-0 ${
                      isSelected ? "text-amber-300" : "text-amber-600"
                    }`}
                  />
                )}
              </div>
              <p className="mt-1 text-lg font-bold tabular-nums">
                {typeof count === "number" ? count : "—"}
              </p>
            </button>
          );
        })}
      </div>

      {/* Search bar */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setActiveQuery(queryInput.trim());
          }}
          className="flex w-full sm:max-w-md gap-2"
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

        {activeQuery && (
          <button
            type="button"
            onClick={() => {
              setQueryInput("");
              setActiveQuery("");
              setPage(1);
            }}
            className="self-start sm:self-auto text-xs font-semibold text-[#0F2A44] underline"
          >
            Clear search &ldquo;{activeQuery}&rdquo;
          </button>
        )}
      </div>

      {loading ? (
        <LoadingCard count={3} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadTickets} />
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-12 text-center">
          <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
          <p className="mt-2.5 text-sm font-semibold text-slate-800">
            No tickets in{" "}
            {PIPELINE_STAGES.find((s) => s.value === activeStatus)?.label ||
              "this view"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {activeStatus !== "" && totalAllCount > 0
              ? `There ${totalAllCount === 1 ? "is" : "are"} ${totalAllCount} ticket(s) in other workflow stages.`
              : "Return tickets submitted by parents will appear here."}
          </p>
          {activeStatus !== "" && totalAllCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setPage(1);
                setStatus("");
              }}
              className="mt-4 inline-flex items-center rounded-xl bg-[#0F2A44] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E3A5F]"
            >
              View All Tickets ({totalAllCount})
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile & small tablet card list */}
          <div className="space-y-3 md:hidden">
            {items.map((t) => {
              const needsAction = t.status === workspace.actionableStatus;
              return (
                <Link
                  key={t.id}
                  href={`/staff/tickets/${t.id}`}
                  className={`block rounded-2xl border bg-white p-4 shadow-sm transition ${
                    needsAction
                      ? "border-amber-300 hover:border-[#0F2A44]"
                      : "border-slate-200 hover:border-[#0F2A44]/40"
                  }`}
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
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      {needsAction ? (
                        <span className="font-semibold text-amber-700">
                          {workspace.actionHint}
                        </span>
                      ) : (
                        formatShortDate(t.created_at)
                      )}
                    </span>
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      {formatPaise(t.refund.amount_paise)}
                    </span>
                  </div>
                </Link>
              );
            })}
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
                    <th className="px-4 py-3 text-right">Action / Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((t) => {
                    const needsAction = t.status === workspace.actionableStatus;
                    return (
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
                        <td className="px-4 py-3.5 text-right text-xs whitespace-nowrap">
                          {needsAction ? (
                            <span className="rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-900">
                              Open &amp; Act →
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              {formatShortDate(t.created_at)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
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
