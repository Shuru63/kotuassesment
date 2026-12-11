from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP


GST_THRESHOLD_PAISE = 250_000  # ₹2,500.00


def parse_rupees_to_paise(value: str | int | Decimal) -> int:
    """Convert rupee strings (e.g. '1299.00') to integer paise using Decimal, never float."""
    if isinstance(value, bool) or isinstance(value, float):
        raise ValueError("Money must be provided as string or integer, not float/bool")
    try:
        dec = Decimal(str(value).strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Invalid money amount: {value!r}") from exc
    if not dec.is_finite() or dec < 0:
        raise ValueError(f"Money amount must be non-negative finite number: {value!r}")
    paise = (dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return int(paise)


def round_half_up_div(numerator: int, denominator: int) -> int:
    """Exact integer division rounded half-up for non-negative numerator and positive denominator."""
    if denominator <= 0:
        raise ValueError("Denominator must be positive")
    if numerator < 0:
        raise ValueError("Numerator must be non-negative")
    return (numerator * 2 + denominator) // (2 * denominator)


@dataclass(frozen=True)
class RefundLineCalc:
    line_item_id: int
    quantity: int
    amount_paise: int
    gst_rate: int
    taxable_paise: int
    cgst_paise: int
    sgst_paise: int
    igst_paise: int

    def to_dict(self) -> dict:
        return {
            "line_item_id": self.line_item_id,
            "quantity": self.quantity,
            "amount_paise": self.amount_paise,
            "gst_rate": self.gst_rate,
            "taxable_paise": self.taxable_paise,
            "cgst_paise": self.cgst_paise,
            "sgst_paise": self.sgst_paise,
            "igst_paise": self.igst_paise,
        }


def calculate_line_refund(
    *,
    line_item_id: int,
    product_type: str,
    unit_price_paise: int,
    line_quantity: int,
    total_discount_paise: int,
    return_quantity: int,
    province_code: str,
) -> RefundLineCalc:
    """
    Calculate refund & GST split in integer paise according to KOTU rules:
    1. line_paid = price * quantity - total_discount
    2. amount = round_half_up(line_paid * k / quantity)
    3. gst_rate = 18 if product_type == 'BELT' or (line_paid / quantity) > 250000 else 5
    4. taxable = round_half_up(amount * 100 / (100 + rate)), tax = amount - taxable
    5. HR -> cgst = floor(tax / 2), sgst = tax - cgst, igst = 0; else igst = tax, cgst = sgst = 0
    """
    if line_quantity <= 0 or return_quantity <= 0 or return_quantity > line_quantity:
        raise ValueError("Invalid line/return quantity")

    line_paid = unit_price_paise * line_quantity - total_discount_paise
    if line_paid < 0:
        line_paid = 0

    amount = round_half_up_div(line_paid * return_quantity, line_quantity)

    is_belt = product_type.strip().upper() == "BELT"
    above_threshold = line_paid > (GST_THRESHOLD_PAISE * line_quantity)
    gst_rate = 18 if (is_belt or above_threshold) else 5

    taxable = round_half_up_div(amount * 100, 100 + gst_rate)
    tax = amount - taxable

    if province_code.strip().upper() == "HR":
        cgst = tax // 2
        sgst = tax - cgst
        igst = 0
    else:
        cgst = 0
        sgst = 0
        igst = tax

    return RefundLineCalc(
        line_item_id=line_item_id,
        quantity=return_quantity,
        amount_paise=amount,
        gst_rate=gst_rate,
        taxable_paise=taxable,
        cgst_paise=cgst,
        sgst_paise=sgst,
        igst_paise=igst,
    )
