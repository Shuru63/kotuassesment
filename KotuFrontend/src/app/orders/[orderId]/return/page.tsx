"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check, Minus, Plus } from "lucide-react";
import { AppShell } from "@/components/common/AppShell";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { GstBreakdownCard } from "@/components/returns/GstBreakdownCard";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ApiError } from "@/services/http";
import { orderService } from "@/services/orders";
import { ticketService } from "@/services/tickets";
import { Order, RefundLine, ReturnReason } from "@/types";
import { createUuid } from "@/utils/format";
import { previewLineRefund } from "@/utils/gst";

const REASONS: { value: ReturnReason; label: string }[] = [
  { value: "WRONG_SIZE", label: "Wrong Size" },
  { value: "DEFECTIVE", label: "Defective / Damaged" },
  { value: "QUALITY_ISSUE", label: "Quality Issue" },
  { value: "OTHER", label: "Other" },
];

export default function LodgeReturnPage() {
  const params = useParams<{ orderId: string }>();
  const router = useRouter();
  const orderIdNum = Number(params.orderId);
  const { session } = useAuthSession("CUSTOMER");

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<ReturnReason>("WRONG_SIZE");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const idempotencyKeyRef = useRef<string>(createUuid());

  const loadOrder = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const res = await orderService.getMyOrders(session.token);
      const found = res.orders.find((o) => o.order_id === orderIdNum) || null;
      if (!found) {
        setError("Order not found for your account.");
      } else {
        setOrder(found);
        const initQty: Record<number, number> = {};
        for (const ln of found.lines) {
          if (ln.eligible && ln.returnable_quantity > 0) {
            initQty[ln.line_item_id] = 0;
          }
        }
        const firstEligible = found.lines.find(
          (l) => l.eligible && l.returnable_quantity > 0
        );
        if (firstEligible) {
          initQty[firstEligible.line_item_id] = 1;
        }
        setQuantities(initQty);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Failed to load order.");
    } finally {
      setLoading(false);
    }
  }, [orderIdNum, router, session]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const adjustQty = (lineId: number, delta: number, maxQty: number) => {
    idempotencyKeyRef.current = createUuid();
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(maxQty, (prev[lineId] || 0) + delta));
      return { ...prev, [lineId]: next };
    });
  };

  const selectedItems = useMemo(() => {
    return Object.entries(quantities)
      .filter(([, q]) => q > 0)
      .map(([id, quantity]) => ({ line_item_id: Number(id), quantity }));
  }, [quantities]);

  const refundPreview = useMemo(() => {
    if (!order) return { totalPaise: 0, lines: [] as RefundLine[] };
    const province = order.shipping_address?.province_code || "DL";
    const lines: RefundLine[] = [];
    let totalPaise = 0;
    for (const item of selectedItems) {
      const line = order.lines.find((l) => l.line_item_id === item.line_item_id);
      if (!line) continue;
      const calc = previewLineRefund(line, item.quantity, province);
      if (calc) {
        lines.push(calc);
        totalPaise += calc.amount_paise;
      }
    }
    return { totalPaise, lines };
  }, [order, selectedItems]);

  const lineTitles = useMemo(() => {
    const map: Record<number, string> = {};
    if (order) {
      for (const ln of order.lines) {
        map[ln.line_item_id] = ln.title;
      }
    }
    return map;
  }, [order]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !session || submitting || selectedItems.length === 0) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const ticket = await ticketService.createTicket(
        session.token,
        {
          order_id: order.order_id,
          type: "RETURN",
          reason,
          items: selectedItems,
          note: note.trim() || undefined,
        },
        idempotencyKeyRef.current
      );
      router.push(`/tickets/${ticket.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : "Could not lodge return. Tap submit again to retry safely."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      mode="CUSTOMER"
      userLabel={session?.label}
      title={order ? `Return ${order.name}` : "Request Return"}
      subtitle="Choose items to return and review your exact GST refund."
    >
      <Link
        href="/orders"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2A44] hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to orders
      </Link>

      {loading ? (
        <LoadingCard count={2} />
      ) : error || !order ? (
        <ErrorBanner
          title="Order unavailable"
          message={error || "Order not found."}
          onRetry={loadOrder}
        />
      ) : (
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-8 items-start"
        >
          <div className="lg:col-span-7 space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-[#0F2A44]">
                1. Select Uniform Items
              </h2>
              <div className="mt-3 space-y-3">
                {order.lines.map((line) => {
                  const qty = quantities[line.line_item_id] || 0;
                  return (
                    <div
                      key={line.line_item_id}
                      className={`rounded-xl border p-3.5 transition ${
                        qty > 0
                          ? "border-[#0F2A44] bg-slate-50"
                          : "border-slate-200 bg-white"
                      } ${!line.eligible ? "opacity-60" : ""}`}
                    >
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {line.title}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 break-all">
                        {line.sku} · Returnable: {line.returnable_quantity}
                      </p>

                      {line.eligible ? (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-slate-600">
                            Return quantity
                          </span>
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={`Decrease ${line.title}`}
                              disabled={qty <= 0}
                              onClick={() =>
                                adjustQty(
                                  line.line_item_id,
                                  -1,
                                  line.returnable_quantity
                                )
                              }
                              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <span className="w-7 text-center text-sm font-bold text-[#0F2A44] tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${line.title}`}
                              disabled={qty >= line.returnable_quantity}
                              onClick={() =>
                                adjustQty(
                                  line.line_item_id,
                                  1,
                                  line.returnable_quantity
                                )
                              }
                              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-2 text-xs font-medium text-slate-500">
                          Not eligible ({line.ineligible_reason})
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-[#0F2A44]">
                2. Reason for Return
              </h2>
              <div className="mt-3 grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-2">
                {REASONS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => {
                      idempotencyKeyRef.current = createUuid();
                      setReason(r.value);
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition min-h-[44px] ${
                      reason === r.value
                        ? "border-[#0F2A44] bg-[#0F2A44] text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <div className="mt-3">
                <label
                  htmlFor="note"
                  className="block text-xs font-medium text-slate-700"
                >
                  Additional note (optional)
                </label>
                <textarea
                  id="note"
                  rows={2}
                  value={note}
                  onChange={(e) => {
                    idempotencyKeyRef.current = createUuid();
                    setNote(e.target.value);
                  }}
                  placeholder="E.g. Need size 34 instead of 32"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F2A44] focus:outline-none focus:ring-2 focus:ring-[#0F2A44]/20"
                />
              </div>
            </section>
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
            {refundPreview.lines.length > 0 ? (
              <GstBreakdownCard
                heading="3. Estimated Refund & GST Breakdown"
                totalPaise={refundPreview.totalPaise}
                lines={refundPreview.lines}
                lineTitles={lineTitles}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-5 text-center text-xs text-slate-500">
                Select at least 1 unit to preview your exact GST refund breakdown.
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-800"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || selectedItems.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3.5 text-sm font-bold text-[#0F2A44] shadow-sm transition hover:bg-amber-300 disabled:opacity-50 disabled:cursor-not-allowed min-h-[48px]"
            >
              <Check className="h-4 w-4" />
              <span>
                {submitting ? "Submitting Return…" : "Confirm & Lodge Return"}
              </span>
            </button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
