"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Package } from "lucide-react";
import { AppShell } from "@/components/common/AppShell";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { OrderCard } from "@/components/orders/OrderCard";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ApiError } from "@/services/http";
import { orderService } from "@/services/orders";
import { ticketService } from "@/services/tickets";
import { Order, Ticket } from "@/types";
import { formatPaise } from "@/utils/format";

export default function OrdersPage() {
  const router = useRouter();
  const { session } = useAuthSession("CUSTOMER");
  const [tab, setTab] = useState<"ORDERS" | "RETURNS">("ORDERS");
  const [orders, setOrders] = useState<Order[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const [ordersRes, ticketsRes] = await Promise.all([
        orderService.getMyOrders(session.token),
        ticketService.getMyTickets(session.token),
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
  }, [router, session]);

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
        <LoadingCard count={2} />
      ) : error ? (
        <ErrorBanner title="Unable to load data" message={error} onRetry={loadData} />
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
            {orders.map((order) => (
              <OrderCard key={order.order_id} order={order} />
            ))}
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
