import { OrderLine, RefundLine } from "./types";

const GST_THRESHOLD_PAISE = 250_000;

export function roundHalfUpDiv(numerator: number, denominator: number): number {
  return Math.floor((numerator * 2 + denominator) / (2 * denominator));
}

export function formatPaise(paise: number): string {
  const rupees = (paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `₹${rupees}`;
}

export function previewLineRefund(
  line: OrderLine,
  returnQuantity: number,
  provinceCode: string
): RefundLine | null {
  if (
    typeof line.price_paise !== "number" ||
    line.quantity <= 0 ||
    returnQuantity <= 0
  ) {
    return null;
  }
  const discount = line.total_discount_paise ?? 0;
  const linePaid = Math.max(0, line.price_paise * line.quantity - discount);
  const amount = roundHalfUpDiv(linePaid * returnQuantity, line.quantity);
  const isBelt = (line.product_type ?? "").trim().toUpperCase() === "BELT";
  const aboveThreshold = linePaid > GST_THRESHOLD_PAISE * line.quantity;
  const gstRate = isBelt || aboveThreshold ? 18 : 5;
  const taxable = roundHalfUpDiv(amount * 100, 100 + gstRate);
  const tax = amount - taxable;

  const isHr = provinceCode.trim().toUpperCase() === "HR";
  const cgst = isHr ? Math.floor(tax / 2) : 0;
  const sgst = isHr ? tax - cgst : 0;
  const igst = isHr ? 0 : tax;

  return {
    line_item_id: line.line_item_id,
    quantity: returnQuantity,
    amount_paise: amount,
    gst_rate: gstRate,
    taxable_paise: taxable,
    cgst_paise: cgst,
    sgst_paise: sgst,
    igst_paise: igst,
  };
}
