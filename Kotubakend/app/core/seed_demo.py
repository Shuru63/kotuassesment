import asyncio
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session_factory, utcnow
from app.core.seed import seed_staff_users
from app.models import Order, OrderLine, Ticket, TicketItem, TicketStatusHistory
from app.services.money import calculate_line_refund


async def _upsert_order(
    session: AsyncSession,
    *,
    order_id: int,
    name: str,
    phone: str,
    email: str,
    created_days_ago: float,
    delivered_days_ago: float | None,
    payment_id: str,
    province: str,
    city: str,
    zip_code: str,
    lines: list[dict[str, Any]],
) -> Order:
    now = utcnow()
    existing = await session.scalar(select(Order).where(Order.id == order_id))
    if existing is not None:
        return existing

    order = Order(
        id=order_id,
        name=name,
        phone=phone,
        email=email,
        created_at=now - timedelta(days=created_days_ago),
        delivered_at=None if delivered_days_ago is None else now - timedelta(days=delivered_days_ago),
        razorpay_payment_id=payment_id,
        shipping_province_code=province,
        shipping_city=city,
        shipping_zip=zip_code,
        updated_at=now,
    )
    session.add(order)
    await session.flush()

    for ln in lines:
        session.add(OrderLine(order_id=order_id, **ln))
    await session.flush()
    return order


async def _create_demo_ticket(
    session: AsyncSession,
    *,
    order_id: int,
    reason: str,
    status: str,
    note: str | None,
    items: list[tuple[int, int]],
    transition_note: str | None = None,
    refund_id: str | None = None,
    created_hours_ago: float = 24.0,
) -> Ticket | None:
    existing = await session.scalar(select(Ticket).where(Ticket.order_id == order_id).limit(1))
    if existing is not None:
        return existing

    order = await session.scalar(select(Order).where(Order.id == order_id))
    if order is None:
        return None
    lines = (await session.scalars(select(OrderLine).where(OrderLine.order_id == order_id))).all()
    lines_by_id = {ln.id: ln for ln in lines}

    refund_lines: list[dict[str, Any]] = []
    total_amount = 0
    for lid, qty in items:
        ln = lines_by_id[lid]
        calc = calculate_line_refund(
            line_item_id=ln.id,
            product_type=ln.product_type,
            unit_price_paise=ln.price_paise,
            line_quantity=ln.quantity,
            total_discount_paise=ln.total_discount_paise,
            return_quantity=qty,
            province_code=order.shipping_province_code,
        )
        refund_lines.append(calc.to_dict())
        total_amount += calc.amount_paise

    created_at = utcnow() - timedelta(hours=created_hours_ago)
    ticket = Ticket(
        order_id=order_id,
        customer_phone=order.phone,
        type="RETURN",
        reason=reason,
        status=status,
        note=note,
        transition_note=transition_note,
        refund_amount_paise=total_amount,
        refund_lines_json=refund_lines,
        refund_id=refund_id,
        refund_in_progress=False,
        created_at=created_at,
        updated_at=created_at,
    )
    session.add(ticket)
    await session.flush()

    for lid, qty in items:
        session.add(TicketItem(ticket_id=ticket.id, line_item_id=lid, quantity=qty))

    history_steps: list[tuple[str | None, str, str, str, str | None, float]] = [
        (None, "LODGED", "CUSTOMER", order.phone, note, created_hours_ago),
    ]
    if status == "REJECTED":
        history_steps.append(
            ("LODGED", "REJECTED", "SUPPORT", "support@kotu.test", transition_note, created_hours_ago - 2),
        )
    elif status in ("WAREHOUSE_PENDING", "TO_BE_REFUNDED", "CLOSED"):
        history_steps.append(
            ("LODGED", "WAREHOUSE_PENDING", "SUPPORT", "support@kotu.test", "Approved for pickup & QC", created_hours_ago - 3),
        )
    if status in ("TO_BE_REFUNDED", "CLOSED"):
        history_steps.append(
            ("WAREHOUSE_PENDING", "TO_BE_REFUNDED", "WAREHOUSE", "warehouse@kotu.test", "Item received & verified", created_hours_ago - 1.5),
        )
    if status == "CLOSED":
        history_steps.append(
            ("TO_BE_REFUNDED", "CLOSED", "ADMIN", "admin@kotu.test", f"Razorpay refund {refund_id}", created_hours_ago - 0.5),
        )

    for from_s, to_s, role, actor, h_note, hrs in history_steps:
        session.add(
            TicketStatusHistory(
                ticket_id=ticket.id,
                from_status=from_s,
                to_status=to_s,
                actor_role=role,
                actor_id=actor,
                note=h_note,
                created_at=utcnow() - timedelta(hours=max(0.1, hrs)),
            )
        )
    await session.flush()
    return ticket


async def seed_demo_data() -> None:
    factory = get_session_factory()
    async with factory() as session:
        await seed_staff_users(session)

        demo_orders = [
            # Parent 1: +919876543210 (all eligibility & ticket states)
            (550100001042, "#KOTU1042", "+919876543210", "parent1@example.com", 5, 2.0, "pay_demo_1042", "HR", "Faridabad", "121002", [
                {"id": 104201, "sku": "SNS-SHIRT-WHT-32", "title": "SNS Shirt White - 32", "product_type": "SHIRT", "quantity": 2, "price_paise": 129900, "total_discount_paise": 0},
                {"id": 104202, "sku": "SNS-BELT-BLK-M", "title": "SNS Belt Black - M", "product_type": "BELT", "quantity": 1, "price_paise": 49900, "total_discount_paise": 0},
                {"id": 104203, "sku": "SNS-TROUSER-GRY-28", "title": "SNS Trouser Grey - 28", "product_type": "TROUSER", "quantity": 1, "price_paise": 149900, "total_discount_paise": 15000},
            ]),
            (550100001043, "#KOTU1043", "+919876543210", "parent1@example.com", 6, 4.0, "pay_demo_1043", "HR", "Gurugram", "122001", [
                {"id": 104301, "sku": "SNS-BLAZER-NVY-38", "title": "SNS Blazer Navy - 38", "product_type": "BLAZER", "quantity": 1, "price_paise": 279900, "total_discount_paise": 0},
            ]),
            (550100001044, "#KOTU1044", "+919876543210", "parent1@example.com", 1, None, "pay_demo_1044", "HR", "Faridabad", "121002", [
                {"id": 104401, "sku": "SNS-TIE-NVY-STD", "title": "SNS School Tie - Standard", "product_type": "TIE", "quantity": 2, "price_paise": 19900, "total_discount_paise": 0},
            ]),
            (550100001045, "#KOTU1045", "+919876543210", "parent1@example.com", 23, 20.0, "pay_demo_1045", "DL", "New Delhi", "110017", [
                {"id": 104501, "sku": "SNS-SHIRT-WHT-30", "title": "SNS Shirt White - 30", "product_type": "SHIRT", "quantity": 1, "price_paise": 129900, "total_discount_paise": 0},
            ]),
            (550100001046, "#KOTU1046", "+919876543210", "parent1@example.com", 9, 6.0, "pay_demo_1046", "DL", "New Delhi", "110017", [
                {"id": 104601, "sku": "SNS-BLAZER-NVY-36", "title": "SNS Blazer Navy - 36", "product_type": "BLAZER", "quantity": 1, "price_paise": 249900, "total_discount_paise": 0},
            ]),
            (550100001047, "#KOTU1047", "+919876543210", "parent1@example.com", 11, 8.0, "pay_demo_1047", "HR", "Rohtak", "124001", [
                {"id": 104701, "sku": "SNS-SKIRT-GRY-28", "title": "SNS Pleated Skirt - 28", "product_type": "SKIRT", "quantity": 1, "price_paise": 119900, "total_discount_paise": 0},
            ]),
            (550100001048, "#KOTU1048", "+919876543210", "parent1@example.com", 13, 10.0, "pay_demo_1048", "DL", "New Delhi", "110020", [
                {"id": 104801, "sku": "SNS-TROUSER-GRY-30", "title": "SNS Trouser Grey - 30", "product_type": "TROUSER", "quantity": 1, "price_paise": 139900, "total_discount_paise": 0},
            ]),
            (550100001049, "#KOTU1049", "+919876543210", "parent1@example.com", 6, 3.0, "pay_demo_1049", "HR", "Panipat", "132103", [
                {"id": 104901, "sku": "SNS-SWEATER-NVY-34", "title": "SNS Pullover Navy - 34", "product_type": "SWEATER", "quantity": 1, "price_paise": 159900, "total_discount_paise": 0},
            ]),
            # Parent 2: +919811223344
            (550100001050, "#KOTU1050", "+919811223344", "parent2@example.com", 5, 2.0, "pay_demo_1050", "MH", "Pune", "411001", [
                {"id": 105001, "sku": "SNS-SHIRT-WHT-34", "title": "SNS Shirt White - 34", "product_type": "SHIRT", "quantity": 2, "price_paise": 129900, "total_discount_paise": 0},
                {"id": 105002, "sku": "SNS-BELT-BLK-S", "title": "SNS Belt Black - S", "product_type": "BELT", "quantity": 1, "price_paise": 59900, "total_discount_paise": 0},
            ]),
            (550100001051, "#KOTU1051", "+919811223344", "parent2@example.com", 8, 5.0, "pay_demo_1051", "MH", "Mumbai", "400001", [
                {"id": 105101, "sku": "SNS-BLAZER-NVY-40", "title": "SNS Blazer Navy - 40", "product_type": "BLAZER", "quantity": 2, "price_paise": 260000, "total_discount_paise": 20000},
            ]),
            (550100001052, "#KOTU1052", "+919811223344", "parent2@example.com", 10, 7.0, "pay_demo_1052", "MH", "Pune", "411001", [
                {"id": 105201, "sku": "SNS-TROUSER-GRY-32", "title": "SNS Trouser Grey - 32", "product_type": "TROUSER", "quantity": 1, "price_paise": 145000, "total_discount_paise": 0},
            ]),
            # Parent 3: +919822334455
            (550100001053, "#KOTU1053", "+919822334455", "parent3@example.com", 4, 1.0, "pay_demo_1053", "KA", "Bengaluru", "560001", [
                {"id": 105301, "sku": "SNS-SHIRT-WHT-28", "title": "SNS Shirt White - 28", "product_type": "SHIRT", "quantity": 3, "price_paise": 99900, "total_discount_paise": 0},
            ]),
            (550100001054, "#KOTU1054", "+919822334455", "parent3@example.com", 9, 6.0, "pay_demo_1054", "KA", "Bengaluru", "560034", [
                {"id": 105401, "sku": "SNS-BLAZER-NVY-42", "title": "SNS Blazer Navy - 42", "product_type": "BLAZER", "quantity": 1, "price_paise": 289900, "total_discount_paise": 0},
            ]),
            (550100001055, "#KOTU1055", "+919822334455", "parent3@example.com", 12, 9.0, "pay_demo_1055", "KA", "Mysuru", "570001", [
                {"id": 105501, "sku": "SNS-BELT-BLK-M", "title": "SNS Belt Black - M", "product_type": "BELT", "quantity": 1, "price_paise": 45000, "total_discount_paise": 0},
            ]),
            # Parent 4: +919833445566
            (550100001056, "#KOTU1056", "+919833445566", "parent4@example.com", 6, 3.0, "pay_demo_1056", "UP", "Noida", "201301", [
                {"id": 105601, "sku": "SNS-POLO-BLU-30", "title": "SNS House Polo Blue - 30", "product_type": "SHIRT", "quantity": 2, "price_paise": 89900, "total_discount_paise": 0},
            ]),
            (550100001057, "#KOTU1057", "+919833445566", "parent4@example.com", 7, 4.0, "pay_demo_1057", "UP", "Lucknow", "226001", [
                {"id": 105701, "sku": "SNS-TRACK-NVY-32", "title": "SNS Track Pant Navy - 32", "product_type": "TROUSER", "quantity": 1, "price_paise": 115000, "total_discount_paise": 0},
            ]),
            (550100001058, "#KOTU1058", "+919833445566", "parent4@example.com", 2, None, "pay_demo_1058", "UP", "Noida", "201301", [
                {"id": 105801, "sku": "SNS-JACKET-NVY-36", "title": "SNS Winter Jacket - 36", "product_type": "JACKET", "quantity": 1, "price_paise": 299900, "total_discount_paise": 0},
            ]),
            # Parent 5: +919844556677
            (550100001059, "#KOTU1059", "+919844556677", "parent5@example.com", 5, 2.0, "pay_demo_1059", "HR", "Sonipat", "131001", [
                {"id": 105901, "sku": "SNS-SHIRT-WHT-32", "title": "SNS Shirt White - 32", "product_type": "SHIRT", "quantity": 2, "price_paise": 129900, "total_discount_paise": 0},
                {"id": 105902, "sku": "SNS-BELT-BLK-L", "title": "SNS Belt Black - L", "product_type": "BELT", "quantity": 1, "price_paise": 55000, "total_discount_paise": 0},
            ]),
            (550100001060, "#KOTU1060", "+919844556677", "parent5@example.com", 10, 7.0, "pay_demo_1060", "HR", "Karnal", "132001", [
                {"id": 106001, "sku": "SNS-TROUSER-GRY-30", "title": "SNS Trouser Grey - 30", "product_type": "TROUSER", "quantity": 1, "price_paise": 135000, "total_discount_paise": 0},
            ]),
            (550100001061, "#KOTU1061", "+919844556677", "parent5@example.com", 14, 11.0, "pay_demo_1061", "HR", "Ambala", "134003", [
                {"id": 106101, "sku": "SNS-BLAZER-NVY-38", "title": "SNS Blazer Navy - 38", "product_type": "BLAZER", "quantity": 1, "price_paise": 269900, "total_discount_paise": 0},
            ]),
        ]

        for oid, name, phone, email, c_days, d_days, pay_id, prov, city, zip_code, lines in demo_orders:
            await _upsert_order(
                session,
                order_id=oid,
                name=name,
                phone=phone,
                email=email,
                created_days_ago=c_days,
                delivered_days_ago=d_days,
                payment_id=pay_id,
                province=prov,
                city=city,
                zip_code=zip_code,
                lines=lines,
            )

        demo_tickets = [
            # 4 LODGED (Support Queue)
            (550100001042, "WRONG_SIZE", "LODGED", "Sleeve is slightly tight, returning 1 shirt", [(104201, 1)], None, None, 6),
            (550100001050, "DEFECTIVE", "LODGED", "Belt buckle clasp is loose", [(105002, 1)], None, None, 5),
            (550100001053, "WRONG_SIZE", "LODGED", "Need smaller size, returning 1 of 3 shirts", [(105301, 1)], None, None, 4),
            (550100001059, "QUALITY_ISSUE", "LODGED", "Collar stitching came loose", [(105901, 1), (105902, 1)], None, None, 3),
            # 4 WAREHOUSE_PENDING (Warehouse Queue)
            (550100001046, "WRONG_SIZE", "WAREHOUSE_PENDING", "Blazer shoulders too wide", [(104601, 1)], None, None, 20),
            (550100001052, "QUALITY_ISSUE", "WAREHOUSE_PENDING", "Zipper stuck on grey trouser", [(105201, 1)], None, None, 18),
            (550100001056, "WRONG_SIZE", "WAREHOUSE_PENDING", "Both polo t-shirts run small", [(105601, 2)], None, None, 15),
            (550100001060, "OTHER", "WAREHOUSE_PENDING", "School switched uniform pattern", [(106001, 1)], None, None, 12),
            # 3 TO_BE_REFUNDED (Admin Refund Queue)
            (550100001047, "WRONG_SIZE", "TO_BE_REFUNDED", "Skirt waist too loose", [(104701, 1)], None, None, 36),
            (550100001054, "DEFECTIVE", "TO_BE_REFUNDED", "Missing inner pocket button", [(105401, 1)], None, None, 30),
            (550100001057, "WRONG_SIZE", "TO_BE_REFUNDED", "Length is too short", [(105701, 1)], None, None, 28),
            # 2 CLOSED (Refunded)
            (550100001048, "WRONG_SIZE", "CLOSED", "Exchanging via fresh order", [(104801, 1)], None, "rfnd_kotu_demo_001", 72),
            (550100001055, "OTHER", "CLOSED", "Bought wrong size belt", [(105501, 1)], None, "rfnd_kotu_demo_002", 60),
            # 2 REJECTED
            (550100001049, "QUALITY_ISSUE", "REJECTED", "Sweater didn't fit well", [(104901, 1)], "Wash tag removed by customer; unit returned to eligible pool", None, 40),
            (550100001061, "DEFECTIVE", "REJECTED", "Minor mark on sleeve", [(106101, 1)], "Ink stain happened after delivery; not manufacturing defect", None, 48),
        ]

        for oid, reason, status, note, items, t_note, rfnd_id, hrs in demo_tickets:
            await _create_demo_ticket(
                session,
                order_id=oid,
                reason=reason,
                status=status,
                note=note,
                items=items,
                transition_note=t_note,
                refund_id=rfnd_id,
                created_hours_ago=hrs,
            )

        await session.commit()
        print("Seeded 20 demo orders and 15 demo return tickets across all workflow states.")


if __name__ == "__main__":
    asyncio.run(seed_demo_data())
