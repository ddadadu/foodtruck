from datetime import date, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, case, func, text
from sqlalchemy.orm import Session, selectinload
from app.auth import get_optional_admin, require_admin
from app.config import kst_now, kst_today, settings
from app.database import get_db
from app.models import Menu, Order, OrderItem
from app.seed import get_or_create_settings
from app.schemas import (
    CustomerOrderCancelRequest,
    DailySummaryResponse,
    OrderChannel,
    OrderCreateRequest,
    OrderResponse,
    OrderStatus,
    OrderStatusUpdateRequest,
    PaymentMethod,
    QueueBoardResponse,
)

router = APIRouter(prefix="/orders", tags=["orders"])

ALLOWED_TRANSITIONS: dict[OrderStatus, set[OrderStatus]] = {
    OrderStatus.RECEIVED: {OrderStatus.COOKING, OrderStatus.CANCELED},
    OrderStatus.COOKING: {OrderStatus.COMPLETED, OrderStatus.RECEIVED, OrderStatus.CANCELED},
    OrderStatus.COMPLETED: {OrderStatus.COOKING},
    OrderStatus.CANCELED: set(),
}


@router.post("", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
def create_order(
    payload: OrderCreateRequest,
    db: Session = Depends(get_db),
    admin_user: Optional[str] = Depends(get_optional_admin),
) -> Order:
    """Create a web or onsite order with unified daily sequential order_number."""
    if payload.channel == OrderChannel.ONSITE and not admin_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="현장 주문 접수는 운영자 로그인이 필요합니다.",
        )

    customer_nickname = payload.customer_nickname.strip()
    if not customer_nickname:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="닉네임을 입력해 주세요.",
        )

    merged_quantities: dict[int, int] = {}
    for item in payload.items:
        merged_quantities[item.menu_id] = merged_quantities.get(item.menu_id, 0) + item.quantity

    menu_ids = list(merged_quantities.keys())
    menus = db.query(Menu).filter(Menu.id.in_(menu_ids)).all()
    menus_by_id = {m.id: m for m in menus}

    missing_ids = [mid for mid in menu_ids if mid not in menus_by_id]
    if missing_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"존재하지 않는 메뉴가 포함되어 있습니다. (id: {missing_ids[0]})",
        )

    sold_out_names = [menus_by_id[mid].name for mid in menu_ids if menus_by_id[mid].is_sold_out]
    if sold_out_names:
        joined = ", ".join(sold_out_names)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"품절된 메뉴는 주문할 수 없습니다: {joined}",
        )

    business_date = kst_today()
    lock_key = int(business_date.strftime("%Y%m%d"))
    db.execute(text("SELECT pg_advisory_xact_lock(:lock_key)"), {"lock_key": lock_key})

    if payload.channel == OrderChannel.WEB:
        truck_cfg = get_or_create_settings(db)
        if truck_cfg.is_web_order_paused:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="현재 운영자가 웹 주문을 일시 중지했습니다. 잠시 후 다시 시도하거나 현장에서 주문해 주세요.",
            )
        if truck_cfg.max_active_orders > 0:
            active_count = (
                db.query(func.count(Order.id))
                .filter(
                    Order.business_date == business_date,
                    Order.status.in_([OrderStatus.RECEIVED.value, OrderStatus.COOKING.value]),
                )
                .scalar()
                or 0
            )
            if active_count >= truck_cfg.max_active_orders:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"현재 진행 중인 주문이 상한({truck_cfg.max_active_orders}건)에 도달해 "
                        "웹 주문을 잠시 중단합니다. 앞 주문 완료 시 자동 재개됩니다."
                    ),
                )

    max_order_num = (
        db.query(func.max(Order.order_number))
        .filter(Order.business_date == business_date)
        .scalar()
    )
    next_order_number = (max_order_num or 0) + 1

    now = kst_now()
    total_amount = 0
    order_items: list[OrderItem] = []
    for mid, qty in merged_quantities.items():
        menu = menus_by_id[mid]
        total_amount += menu.price * qty
        order_items.append(
            OrderItem(
                menu_id=menu.id,
                menu_name_snapshot=menu.name,
                unit_price_snapshot=menu.price,
                quantity=qty,
            )
        )

    memo = payload.memo.strip() if payload.memo and payload.memo.strip() else None
    order = Order(
        business_date=business_date,
        order_number=next_order_number,
        customer_nickname=customer_nickname,
        channel=payload.channel.value,
        payment_method=payload.payment_method.value,
        status=OrderStatus.RECEIVED.value,
        total_amount=total_amount,
        memo=memo,
        created_at=now,
        updated_at=now,
        items=order_items,
    )
    db.add(order)
    db.commit()

    created = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.id == order.id)
        .one()
    )
    return created


@router.get("/board", response_model=QueueBoardResponse)
def get_queue_board(db: Session = Depends(get_db)) -> QueueBoardResponse:
    """Return today's public live queue numbers without exposing customer nicknames."""
    query_date = kst_today()
    orders = (
        db.query(Order)
        .filter(
            Order.business_date == query_date,
            Order.status.in_(
                [
                    OrderStatus.RECEIVED.value,
                    OrderStatus.COOKING.value,
                    OrderStatus.COMPLETED.value,
                ]
            ),
        )
        .order_by(Order.order_number.asc())
        .all()
    )

    received_numbers = [o.order_number for o in orders if o.status == OrderStatus.RECEIVED.value]
    cooking_numbers = [o.order_number for o in orders if o.status == OrderStatus.COOKING.value]
    completed_orders = sorted(
        [o for o in orders if o.status == OrderStatus.COMPLETED.value],
        key=lambda o: o.updated_at,
        reverse=True,
    )
    completed_numbers = [o.order_number for o in completed_orders[:8]]

    waiting_count = len(received_numbers) + len(cooking_numbers)
    truck_cfg = get_or_create_settings(db)
    estimated_wait_minutes = waiting_count * truck_cfg.avg_prep_minutes

    if truck_cfg.is_web_order_paused:
        web_order_available = False
        web_order_block_reason = "현재 운영자가 웹 주문을 일시 중지했습니다. 잠시 후 다시 이용해 주세요."
    elif truck_cfg.max_active_orders > 0 and waiting_count >= truck_cfg.max_active_orders:
        web_order_available = False
        web_order_block_reason = (
            f"현재 주문 폭주로 웹 접수를 잠시 쉬고 있습니다 ({waiting_count}/{truck_cfg.max_active_orders}팀). "
            "앞 주문 완료 시 자동 재개됩니다."
        )
    else:
        web_order_available = True
        web_order_block_reason = None

    return QueueBoardResponse(
        business_date=query_date,
        waiting_count=waiting_count,
        estimated_wait_minutes=estimated_wait_minutes,
        avg_prep_minutes=truck_cfg.avg_prep_minutes,
        max_active_orders=truck_cfg.max_active_orders,
        is_web_order_paused=truck_cfg.is_web_order_paused,
        web_order_available=web_order_available,
        web_order_block_reason=web_order_block_reason,
        received_numbers=received_numbers,
        cooking_numbers=cooking_numbers,
        completed_numbers=completed_numbers,
    )


@router.post("/cancel", response_model=OrderResponse)
def cancel_customer_order(
    payload: CustomerOrderCancelRequest,
    db: Session = Depends(get_db),
) -> Order:
    """Allow a customer to cancel their own order only while status is RECEIVED."""
    cleaned_nickname = payload.nickname.strip()
    if not cleaned_nickname:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="닉네임을 입력해 주세요.",
        )

    query_date = payload.date or kst_today()
    order = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.business_date == query_date, Order.order_number == payload.order_number)
        .first()
    )
    if not order or order.customer_nickname.strip().lower() != cleaned_nickname.lower():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="주문번호 또는 닉네임이 일치하는 주문을 찾을 수 없습니다.",
        )

    current_status = OrderStatus(order.status)
    if current_status == OrderStatus.COOKING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="이미 조리가 시작되어 주문을 취소할 수 없습니다.",
        )
    if current_status == OrderStatus.COMPLETED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="이미 완료된 주문은 취소할 수 없습니다.",
        )
    if current_status == OrderStatus.CANCELED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="이미 취소된 주문입니다.",
        )

    order.status = OrderStatus.CANCELED.value
    order.updated_at = kst_now()
    db.commit()

    updated = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.id == order.id)
        .one()
    )
    return updated


@router.get("/lookup", response_model=OrderResponse)
def lookup_order(
    order_number: int = Query(..., ge=1),
    nickname: str = Query(..., min_length=1, max_length=40),
    target_date: Optional[date] = Query(default=None, alias="date"),
    db: Session = Depends(get_db),
) -> Order:
    """Look up a single order by order_number and customer nickname."""
    cleaned_nickname = nickname.strip()
    if not cleaned_nickname:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="닉네임을 입력해 주세요.",
        )

    query_date = target_date or kst_today()
    order = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.business_date == query_date, Order.order_number == order_number)
        .first()
    )
    if not order or order.customer_nickname.strip().lower() != cleaned_nickname.lower():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="주문번호 또는 닉네임이 일치하는 주문을 찾을 수 없습니다.",
        )
    return order


@router.get("/summary", response_model=DailySummaryResponse)
def daily_summary(
    target_date: Optional[date] = Query(default=None, alias="date"),
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> DailySummaryResponse:
    """Return end-of-day summary statistics and full order list for the target date."""
    query_date = target_date or kst_today()
    orders = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.business_date == query_date)
        .order_by(Order.order_number.asc())
        .all()
    )

    counts_by_status = {s.value: 0 for s in OrderStatus}
    counts_by_channel = {c.value: 0 for c in OrderChannel}
    counts_by_payment_method = {p.value: 0 for p in PaymentMethod}
    total_revenue = 0
    canceled_amount = 0

    for order in orders:
        counts_by_status[order.status] = counts_by_status.get(order.status, 0) + 1
        counts_by_channel[order.channel] = counts_by_channel.get(order.channel, 0) + 1
        counts_by_payment_method[order.payment_method] = (
            counts_by_payment_method.get(order.payment_method, 0) + 1
        )
        if order.status == OrderStatus.CANCELED.value:
            canceled_amount += order.total_amount
        else:
            total_revenue += order.total_amount

    return DailySummaryResponse(
        business_date=query_date,
        total_orders=len(orders),
        counts_by_status=counts_by_status,
        counts_by_channel=counts_by_channel,
        counts_by_payment_method=counts_by_payment_method,
        total_revenue=total_revenue,
        canceled_amount=canceled_amount,
        orders=orders,
    )


@router.get("", response_model=list[OrderResponse])
def list_orders(
    target_date: Optional[date] = Query(default=None, alias="date"),
    order_status: Optional[OrderStatus] = Query(default=None, alias="status"),
    channel: Optional[OrderChannel] = Query(default=None),
    sort: str = Query(default="onsite_first", pattern="^(onsite_first|fifo)$"),
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> list[Order]:
    """List unified web & onsite orders sorted by onsite priority or FIFO."""
    query_date = target_date or kst_today()
    query = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.business_date == query_date)
    )
    if order_status is not None:
        query = query.filter(Order.status == order_status.value)
    if channel is not None:
        query = query.filter(Order.channel == channel.value)

    if sort == "fifo":
        return query.order_by(Order.order_number.asc()).all()

    urgent_cutoff = kst_now() - timedelta(minutes=settings.WEB_PRIORITY_WAIT_MINUTES)
    priority_tier = case(
        (Order.status == OrderStatus.COOKING.value, 0),
        (
            and_(
                Order.status == OrderStatus.RECEIVED.value,
                Order.channel == OrderChannel.WEB.value,
                Order.created_at <= urgent_cutoff,
            ),
            1,
        ),
        (
            and_(
                Order.status == OrderStatus.RECEIVED.value,
                Order.channel == OrderChannel.ONSITE.value,
            ),
            2,
        ),
        (Order.status == OrderStatus.RECEIVED.value, 3),
        (Order.status == OrderStatus.COMPLETED.value, 4),
        else_=5,
    )
    return query.order_by(
        priority_tier.asc(),
        Order.order_number.asc(),
    ).all()


@router.patch("/{order_id}/status", response_model=OrderResponse)
def update_order_status(
    order_id: int,
    payload: OrderStatusUpdateRequest,
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
) -> Order:
    """Transition an order status along allowed operator workflow."""
    order = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.id == order_id)
        .first()
    )
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="주문을 찾을 수 없습니다.",
        )

    current_status = OrderStatus(order.status)
    target_status = payload.status
    if current_status == target_status:
        return order

    if target_status not in ALLOWED_TRANSITIONS[current_status]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"현재 상태({current_status.value})에서 {target_status.value}(으)로 변경할 수 없습니다.",
        )

    order.status = target_status.value
    order.updated_at = kst_now()
    db.commit()

    updated = (
        db.query(Order)
        .options(selectinload(Order.items))
        .filter(Order.id == order.id)
        .one()
    )
    return updated
