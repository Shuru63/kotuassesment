import { Ticket } from "@/types";

export function ReturnedItemsCard({ ticket }: { ticket: Ticket }) {
  const items =
    ticket.line_items && ticket.line_items.length > 0
      ? ticket.line_items
      : ticket.items.map((it) => ({
          line_item_id: it.line_item_id,
          sku: null,
          title: `Item #${it.line_item_id}`,
          product_type: null,
          quantity: it.quantity,
        }));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <h2 className="text-sm font-semibold text-[#0F2A44]">
          Returned Uniform Items
        </h2>
        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 tabular-nums">
          {ticket.total_units ?? items.reduce((s, i) => s + i.quantity, 0)} unit(s)
          {typeof ticket.package_weight_grams === "number" &&
            ` · ${ticket.package_weight_grams}g`}
        </span>
      </div>
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li
            key={item.line_item_id}
            className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs"
          >
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 break-words">
                {item.title}
              </p>
              {item.sku && (
                <p className="mt-0.5 font-mono text-[11px] text-slate-500 break-all">
                  {item.sku}
                  {item.product_type ? ` · ${item.product_type}` : ""}
                </p>
              )}
            </div>
            <span className="shrink-0 rounded-md bg-white border border-slate-200 px-2 py-1 font-bold text-[#0F2A44] tabular-nums">
              Qty {item.quantity}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
