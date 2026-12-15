from datetime import date, datetime
from enum import Enum
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class OrderChannel(str, Enum):
    WEB = "WEB"
    ONSITE = "ONSITE"


class PaymentMethod(str, Enum):
    CARD = "CARD"
    TRANSFER = "TRANSFER"
    PAY_AT_COUNTER = "PAY_AT_COUNTER"


class OrderStatus(str, Enum):
    RECEIVED = "RECEIVED"
    COOKING = "COOKING"
    COMPLETED = "COMPLETED"
    CANCELED = "CANCELED"


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


class AdminUserResponse(BaseModel):
    username: str


class MenuResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    price: int
    description: str
    emoji: str
    is_sold_out: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime


class SoldOutUpdateRequest(BaseModel):
    is_sold_out: bool


class MenuCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    price: int = Field(ge=0, le=1000000)
    description: str = Field(default="", max_length=200)
    emoji: str = Field(default="🍽️", min_length=1, max_length=16)
    sort_order: Optional[int] = Field(default=None, ge=0, le=9999)


class MenuUpdateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    price: int = Field(ge=0, le=1000000)
    description: str = Field(default="", max_length=200)
    emoji: str = Field(default="🍽️", min_length=1, max_length=16)
    sort_order: int = Field(ge=0, le=9999)
    is_sold_out: Optional[bool] = None


class MenuDeleteResponse(BaseModel):
    deleted_id: int
    name: str


class OrderItemCreate(BaseModel):
    menu_id: int = Field(ge=1)
    quantity: int = Field(ge=1, le=99)


class OrderCreateRequest(BaseModel):
    channel: OrderChannel
    payment_method: PaymentMethod
    customer_nickname: str = Field(min_length=1, max_length=40)
    items: list[OrderItemCreate] = Field(min_length=1)
    memo: Optional[str] = Field(default=None, max_length=200)


class OrderStatusUpdateRequest(BaseModel):
    status: OrderStatus


class OrderItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    menu_id: Optional[int]
    menu_name_snapshot: str
    unit_price_snapshot: int
    quantity: int


class OrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    business_date: date
    order_number: int
    customer_nickname: str
    channel: OrderChannel
    payment_method: PaymentMethod
    status: OrderStatus
    total_amount: int
    memo: Optional[str]
    created_at: datetime
    updated_at: datetime
    items: list[OrderItemResponse]


class DailySummaryResponse(BaseModel):
    business_date: date
    total_orders: int
    counts_by_status: dict[str, int]
    counts_by_channel: dict[str, int]
    counts_by_payment_method: dict[str, int]
    total_revenue: int
    canceled_amount: int
    orders: list[OrderResponse]


class QueueBoardResponse(BaseModel):
    business_date: date
    waiting_count: int
    estimated_wait_minutes: int
    avg_prep_minutes: int
    max_active_orders: int
    is_web_order_paused: bool
    web_order_available: bool
    web_order_block_reason: Optional[str] = None
    received_numbers: list[int]
    cooking_numbers: list[int]
    completed_numbers: list[int]


class TruckSettingsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    is_web_order_paused: bool
    max_active_orders: int
    avg_prep_minutes: int
    updated_at: datetime


class TruckSettingsUpdateRequest(BaseModel):
    is_web_order_paused: Optional[bool] = None
    max_active_orders: Optional[int] = Field(default=None, ge=0, le=200)
    avg_prep_minutes: Optional[int] = Field(default=None, ge=1, le=60)


class CustomerOrderCancelRequest(BaseModel):
    order_number: int = Field(ge=1)
    nickname: str = Field(min_length=1, max_length=40)
    date: Optional[date] = None
