"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Package,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, api, getStoredSession } from "@/lib/api";
import { formatPaise } from "@/lib/gst";
import { Order, Ticket } from "@/lib/types";

const INELIGIBLE_LABELS: Record<string, string> = {
  NOT_DELIVERED: "Not delivered yet",
  OUTSIDE_RETURN_WINDOW: "15-day window closed",
  FULLY_RETURNED: "All units returned",
};

export default function OrdersPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"ORDERS" | "RETURNS">("ORDERS");
  const [orders, setOrders] = useState<Order[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const session = getStoredSession();
    if (!session || session.mode !== "CUSTOMER") {
      router.replace("/login");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [ordersRes, ticketsRes] = await Promise.all([
        api.getMyOrders(session.token),
        api.getMyTickets(session.token),
      ]);
      setOrders(ordersRes.orders);
      setTickets(ticketsRes.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(
        err instanceof ApiError ? err.message : "Failed to load your orders."
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <AppShell
      mode="CUSTOMER"
      title="My Uniform Orders"
      subtitle="Select a delivered order within 15 days to lodge a return."
    >
      <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setTab("ORDERS")}
          className={`rounded-lg py-2.5 text-xs font-semibold transition ${
            tab === "ORDERS"
              ? "bg-white text-[#0F2A44] shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("RETURNS")}
          className={`rounded-lg py-2.5 text-xs font-semibold transition ${
            tab === "RETURNS"
              ? "bg-white text-[#0F2A44] shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          My Returns ({tickets.length})
        </button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-36 rounded-2xl border border-slate-200 bg-white p-4 animate-pulse"
            >
              <div className="h-4 w-32 rounded bg-slate-200" />
              <div className="mt-3 h-3 w-48 rounded bg-slate-100" />
              <div className="mt-6 h-10 w-full rounded-xl bg-slate-100" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Unable to load data</p>
              <p className="mt-0.5 text-xs text-rose-700">{error}</p>
              <button
                type="button"
                onClick={loadData}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          </div>
        </div>
      ) : tab === "ORDERS" ? (
        orders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <Package className="mx-auto h-10 w-10 text-slate-300" />
            <h2 className="mt-3 text-base font-semibold text-slate-800">
              No orders found
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Orders placed with your phone number will appear here once synced.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const hasEligible = order.lines.some((l) => l.eligible);
              return (
                <article
                  key={order.order_id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-[#0F2A44] truncate">
                        {order.name}
                      </h2>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                        {order.delivered_at ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            <span>
                              Delivered{" "}
                              {new Date(order.delivered_at).toLocaleDateString(
                                "en-IN",
                                {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                }
                              )}
                            </span>
                          </>
                        ) : (
                          <>
                            <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                            <span>In transit (not delivered yet)</span>
                          </>
                        )}
                      </p>
                    </div>
                    {order.shipping_address && (
                      <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
                        {order.shipping_address.province_code} ·{" "}
                        {order.shipping_address.zip}
                      </span>
                    )}
                  </div>

                  <ul className="mt-3 space-y-2.5">
                    {order.lines.map((line) => (
                      <li
                        key={line.line_item_id}
                        className="rounded-xl bg-slate-50 px-3 py-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 leading-snug">
                              {line.title}
                            </p>
                            <p className="mt-0.5 text-[11px] font-mono text-slate-500">
                              {line.sku} · Qty {line.quantity}
                            </p>
                          </div>
                          {typeof line.price_paise === "number" && (
                            <span className="shrink-0 text-xs font-semibold text-slate-800">
                              {formatPaise(line.price_paise)}
                            </span>
                          )}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-600">
                            Returnable:{" "}
                            <strong className="text-slate-900">
                              {line.returnable_quantity}
                            </strong>
                          </span>
                          {line.eligible ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                              Eligible
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {INELIGIBLE_LABELS[line.ineligible_reason || ""] ||
                                line.ineligible_reason}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {hasEligible && (
                    <Link
                      href={`/orders/${order.order_id}/return`}
                      className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A44] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1E3A5F] min-h-[44px]"
                    >
                      <span>Request Return</span>
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : tickets.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-base font-semibold text-slate-800">
            No return requests yet
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Once you lodge a return, you can track warehouse inspection and
            refund status here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <Link
              key={t.id}
              href={`/tickets/${t.id}`}
              className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-[#0F2A44]/40 transition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#0F2A44]">
                  Ticket #{t.id} · {t.order_name || `Order ${t.order_id}`}
                </span>
                <StatusBadge status={t.status} />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
                <span>
                  {t.items.reduce((acc, i) => acc + i.quantity, 0)} unit(s) ·{" "}
                  {t.reason.replace("_", " ")}
                </span>
                <span className="font-semibold text-slate-900">
                  {formatPaise(t.refund.amount_paise)}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  );
}
