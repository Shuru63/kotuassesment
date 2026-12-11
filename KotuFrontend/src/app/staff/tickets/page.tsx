"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Headset,
  Search,
  Sparkles,
  Warehouse,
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

interface StageTab {
  value: "" | TicketStatus;
  label: string;
}

interface RoleWorkspaceConfig {
  title: string;
  subtitle: string;
  bannerText: string;
  bannerClasses: string;
  defaultStatus: "" | TicketStatus;
  actionableStatus: TicketStatus;
  actionHint: string;
  tabs: StageTab[];
}

const ROLE_WORKSPACES: Record<StaffRole, RoleWorkspaceConfig> = {
  SUPPORT: {
    title: "Support Triage Desk",
    subtitle:
      "Review parent return reasons, inspect item claims, and approve to Warehouse or reject with a note.",
    bannerText:
      "Support Scope: You can approve LODGED tickets to Warehouse or reject them with a mandatory note.",
    bannerClasses: "border-sky-200 bg-sky-50 text-sky-900",
    defaultStatus: "LODGED",
    actionableStatus: "LODGED",
    actionHint: "Review & Approve/Reject",
    tabs: [
      { value: "LODGED", label: "Needs Review" },
      { value: "WAREHOUSE_PENDING", label: "Sent to Warehouse" },
      { value: "REJECTED", label: "Rejected" },
      { value: "", label: "All Tickets" },
    ],
  },
  WAREHOUSE: {
    title: "Warehouse & Logistics Desk",
    subtitle:
      "Compare iThink & ShipDelight pickup rates by pincode/weight and mark returned uniforms inspected.",
    bannerText:
      "Warehouse Scope: You handle pickup courier rates and quality inspection on WAREHOUSE_PENDING tickets.",
    bannerClasses: "border-teal-200 bg-teal-50 text-teal-900",
    defaultStatus: "WAREHOUSE_PENDING",
    actionableStatus: "WAREHOUSE_PENDING",
    actionHint: "Compare Rates & Inspect",
    tabs: [
      { value: "WAREHOUSE_PENDING", label: "Awaiting Inspection" },
      { value: "TO_BE_REFUNDED", label: "Inspected (To Refund)" },
      { value: "CLOSED", label: "Completed" },
      { value: "", label: "All Tickets" },
    ],
  },
  ADMIN: {
    title: "Admin Finance & Operations",
    subtitle:
      "Execute exactly-once Razorpay GST refunds and oversee every return across Support and Warehouse.",
    bannerText:
      "Admin Scope: Full pipeline visibility, stage overrides, GST audit logs, and exclusive Razorpay refund payout.",
    bannerClasses: "border-emerald-200 bg-emerald-50 text-emerald-900",
    defaultStatus: "TO_BE_REFUNDED",
    actionableStatus: "TO_BE_REFUNDED",
    actionHint: "Issue Razorpay Refund",
    tabs: [
      { value: "TO_BE_REFUNDED", label: "Ready for Refund" },
      { value: "LODGED", label: "Lodged" },
      { value: "WAREHOUSE_PENDING", label: "Warehouse" },
      { value: "CLOSED", label: "Closed" },
      { value: "REJECTED", label: "Rejected" },
      { value: "", label: "All Tickets" },
    ],
  },
};

export default function StaffTicketsPage() {
  const router = useRouter();
  const { session } = useAuthSession("STAFF");
  const role: StaffRole = session?.role ?? "SUPPORT";
  const workspace = ROLE_WORKSPACES[role];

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
        ...workspace.tabs.map((tab) =>
          staffService.listTickets(session.token, {
            status: tab.value || undefined,
            page: 1,
            page_size: 1,
          })
        ),
      ]);

      setItems(listRes.items);
      setTotal(listRes.total);

      const nextCounts: Record<string, number> = {};
      workspace.tabs.forEach((tab, idx) => {
        nextCounts[tab.value || "ALL"] = countRes[idx]?.total ?? 0;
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
  }, [activeQuery, activeStatus, page, router, session, status, workspace.tabs]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const totalAllCount = stageCounts["ALL"] ?? 0;

  const RoleIcon = useMemo(() => {
    if (role === "WAREHOUSE") return Warehouse;
    if (role === "ADMIN") return CreditCard;
    return Headset;
  }, [role]);

  return (
    <AppShell
      mode="STAFF"
      badge={session?.role}
      userLabel={session?.label}
      title={workspace.title}
      subtitle={workspace.subtitle}
    >
      {/* Role identity & permission banner */}
      <div
        className={`mb-4 flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-medium ${workspace.bannerClasses}`}
      >
        <RoleIcon className="h-4 w-4 shrink-0 mt-0.5" />
        <span>{workspace.bannerText}</span>
      </div>

      {/* Role-specific stage cards */}
      <div
        className={`mb-5 grid gap-2.5 ${
          workspace.tabs.length <= 4
            ? "grid-cols-2 sm:grid-cols-4"
            : "grid-cols-2 xs:grid-cols-3 lg:grid-cols-6"
        }`}
      >
        {workspace.tabs.map((tab) => {
          const countKey = tab.value || "ALL";
          const count = stageCounts[countKey];
          const isSelected = activeStatus === tab.value;
          const isMyQueue =
            tab.value !== "" && tab.value === workspace.actionableStatus;
          return (
            <button
              key={tab.label}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(tab.value);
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
                  {tab.label}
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
            {workspace.tabs.find((s) => s.value === activeStatus)?.label ||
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
          {/* Mobile card list tailored per role */}
          <div className="space-y-3 md:hidden">
            {items.map((t) => {
              const needsAction = t.status === workspace.actionableStatus;
              const units =
                t.total_units ??
                t.items.reduce((sum, item) => sum + item.quantity, 0);
              const weightGrams = t.package_weight_grams ?? 500 * units;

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
                      {role === "WAREHOUSE" ? (
                        <p className="mt-0.5 text-xs text-slate-500">
                          Pickup: {t.shipping_address?.city || ""}{" "}
                          {t.shipping_address?.province_code}{" "}
                          {t.shipping_address?.zip} · {weightGrams}g ({units}u)
                        </p>
                      ) : (
                        <p className="mt-0.5 text-xs text-slate-500 break-all">
                          {t.customer_phone} · {t.reason.replace("_", " ")}
                        </p>
                      )}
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
                    {role === "ADMIN" ? (
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatPaise(t.refund.amount_paise)}
                      </span>
                    ) : role === "WAREHOUSE" ? (
                      <span className="font-mono text-xs font-semibold text-slate-800">
                        {t.line_items?.[0]?.sku || `${units} item(s)`}
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-slate-700">
                        {units} unit(s)
                      </span>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>

          {/* Desktop table view tailored per role */}
          <div className="hidden md:block overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Ticket</th>
                    <th className="px-4 py-3">Order</th>
                    {role === "WAREHOUSE" ? (
                      <>
                        <th className="px-4 py-3">Uniform Items</th>
                        <th className="px-4 py-3">Pickup Pincode</th>
                        <th className="px-4 py-3 text-right">Weight</th>
                      </>
                    ) : role === "SUPPORT" ? (
                      <>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Claim &amp; Reason</th>
                        <th className="px-4 py-3">Parent Note</th>
                      </>
                    ) : (
                      <>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3 text-right">Refund (₹)</th>
                        <th className="px-4 py-3">Razorpay ID</th>
                      </>
                    )}
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((t) => {
                    const needsAction = t.status === workspace.actionableStatus;
                    const units =
                      t.total_units ??
                      t.items.reduce((sum, item) => sum + item.quantity, 0);
                    const weightGrams = t.package_weight_grams ?? 500 * units;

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

                        {role === "WAREHOUSE" ? (
                          <>
                            <td className="px-4 py-3.5 text-xs text-slate-700">
                              {t.line_items?.length
                                ? t.line_items
                                    .map((li) => `${li.sku || li.title} ×${li.quantity}`)
                                    .join(", ")
                                : `${units} unit(s)`}
                            </td>
                            <td className="px-4 py-3.5 text-xs font-medium text-slate-700">
                              {t.shipping_address?.city || ""}{" "}
                              {t.shipping_address?.province_code}{" "}
                              <span className="font-mono">
                                {t.shipping_address?.zip}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                              {weightGrams}g ({units}u)
                            </td>
                          </>
                        ) : role === "SUPPORT" ? (
                          <>
                            <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                              {t.customer_phone}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-700">
                              <span className="font-semibold">
                                {t.reason.replace("_", " ")}
                              </span>{" "}
                              · {units} unit(s)
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-500 max-w-[200px] truncate">
                              {t.note || "—"}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                              {t.customer_phone}
                            </td>
                            <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums">
                              {formatPaise(t.refund.amount_paise)}
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                              {t.refund_id || "—"}
                            </td>
                          </>
                        )}

                        <td className="px-4 py-3.5">
                          <StatusBadge status={t.status} />
                        </td>
                        <td className="px-4 py-3.5 text-right text-xs whitespace-nowrap">
                          {needsAction ? (
                            <span className="rounded-md bg-amber-100 px-2.5 py-1 font-semibold text-amber-900">
                              {workspace.actionHint} →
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
