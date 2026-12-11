import pytest

from app.services.money import (
    calculate_line_refund,
    parse_rupees_to_paise,
    round_half_up_div,
)
from app.services.phone import normalize_indian_phone


def test_parse_rupees_to_paise_exact():
    assert parse_rupees_to_paise("1299.00") == 129900
    assert parse_rupees_to_paise("0.00") == 0
    assert parse_rupees_to_paise("2500.01") == 250001
    assert parse_rupees_to_paise("19.99") == 1999
    assert parse_rupees_to_paise("100") == 10000


def test_parse_rupees_rejects_float_and_negative():
    with pytest.raises(ValueError):
        parse_rupees_to_paise(12.99)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        parse_rupees_to_paise("-10.00")


def test_round_half_up_div():
    assert round_half_up_div(1, 2) == 1
    assert round_half_up_div(3, 2) == 2
    assert round_half_up_div(4, 3) == 1
    assert round_half_up_div(5, 3) == 2


def test_worked_example_hr_shirt():
    # Contract example: ₹1,299 shirt to HR, 1 unit -> amount 129900, 5% -> taxable 123714, CGST 3093, SGST 3093
    res = calculate_line_refund(
        line_item_id=1111,
        product_type="SHIRT",
        unit_price_paise=129900,
        line_quantity=2,
        total_discount_paise=0,
        return_quantity=1,
        province_code="HR",
    )
    assert res.amount_paise == 129900
    assert res.gst_rate == 5
    assert res.taxable_paise == 123714
    assert res.cgst_paise == 3093
    assert res.sgst_paise == 3093
    assert res.igst_paise == 0


def test_interstate_dl_shirt():
    res = calculate_line_refund(
        line_item_id=1111,
        product_type="SHIRT",
        unit_price_paise=129900,
        line_quantity=2,
        total_discount_paise=0,
        return_quantity=1,
        province_code="DL",
    )
    assert res.amount_paise == 129900
    assert res.gst_rate == 5
    assert res.taxable_paise == 123714
    assert res.cgst_paise == 0
    assert res.sgst_paise == 0
    assert res.igst_paise == 6186


def test_belt_always_18_percent_gst():
    res = calculate_line_refund(
        line_item_id=2222,
        product_type="BELT",
        unit_price_paise=49900,
        line_quantity=1,
        total_discount_paise=0,
        return_quantity=1,
        province_code="HR",
    )
    assert res.gst_rate == 18
    # round_half_up(49900 * 100 / 118) = 42288; tax = 7612; cgst = 3806, sgst = 3806
    assert res.taxable_paise == 42288
    assert res.cgst_paise == 3806
    assert res.sgst_paise == 3806
    assert res.igst_paise == 0


def test_2500_rupee_gst_threshold_boundary():
    # Exactly ₹2,500.00 -> NOT greater than ₹2,500 -> 5%
    at_boundary = calculate_line_refund(
        line_item_id=1,
        product_type="BLAZER",
        unit_price_paise=250000,
        line_quantity=1,
        total_discount_paise=0,
        return_quantity=1,
        province_code="MH",
    )
    assert at_boundary.gst_rate == 5

    # ₹2,500.01 -> greater than ₹2,500 -> 18%
    above_boundary = calculate_line_refund(
        line_item_id=2,
        product_type="BLAZER",
        unit_price_paise=250001,
        line_quantity=1,
        total_discount_paise=0,
        return_quantity=1,
        province_code="MH",
    )
    assert above_boundary.gst_rate == 18


def test_discount_brings_unit_price_below_2500_threshold():
    # 2 blazers @ ₹2,600 = ₹5,200 minus ₹300 discount = ₹4,900 -> ₹2,450/unit -> 5%
    res = calculate_line_refund(
        line_item_id=3,
        product_type="BLAZER",
        unit_price_paise=260000,
        line_quantity=2,
        total_discount_paise=30000,
        return_quantity=1,
        province_code="HR",
    )
    assert res.gst_rate == 5
    assert res.amount_paise == 245000
    assert res.taxable_paise + res.cgst_paise + res.sgst_paise == res.amount_paise


def test_odd_tax_in_hr_gives_sgst_the_extra_paisa():
    # Find an amount with odd tax in HR: amount = 10000 (₹100), rate = 5 -> taxable = 9524, tax = 476 (even)
    # amount = 10100 (₹101), rate = 5 -> round(10100*100/105) = 9619, tax = 481 (odd!) -> cgst = 240, sgst = 241
    res = calculate_line_refund(
        line_item_id=4,
        product_type="TIE",
        unit_price_paise=10100,
        line_quantity=1,
        total_discount_paise=0,
        return_quantity=1,
        province_code="HR",
    )
    assert res.taxable_paise == 9619
    assert res.cgst_paise == 240
    assert res.sgst_paise == 241
    assert res.igst_paise == 0
    assert res.taxable_paise + res.cgst_paise + res.sgst_paise == res.amount_paise


def test_partial_return_half_up_rounding():
    # line_paid = 10001 paise for qty 2 -> returning 1 unit = round_half_up(10001 / 2) = 5001 paise
    res = calculate_line_refund(
        line_item_id=5,
        product_type="SHIRT",
        unit_price_paise=5001,
        line_quantity=2,
        total_discount_paise=1,
        return_quantity=1,
        province_code="DL",
    )
    assert res.amount_paise == 5001


def test_phone_normalization():
    assert normalize_indian_phone("+919876543210") == "+919876543210"
    assert normalize_indian_phone("+91 98765 43210") == "+919876543210"
    assert normalize_indian_phone("919876543210") == "+919876543210"
    assert normalize_indian_phone("09876543210") == "+919876543210"
    assert normalize_indian_phone("98765-43210") == "+919876543210"
    assert normalize_indian_phone("6123456789") == "+916123456789"
    assert normalize_indian_phone("5123456789") is None
    assert normalize_indian_phone("987654321") is None
    assert normalize_indian_phone("not-a-phone") is None
