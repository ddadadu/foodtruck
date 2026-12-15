export type OrderChannel = "WEB" | "ONSITE";
export type PaymentMethod = "CARD" | "TRANSFER" | "PAY_AT_COUNTER";
export type OrderStatus = "RECEIVED" | "COOKING" | "COMPLETED" | "CANCELED";

export interface HealthResponse {
  status: string;
  db: string;
  business_date: string;
}

export interface Menu {
  id: number;
  name: string;
  price: number;
  description: string;
  emoji: string;
  is_sold_out: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface MenuCreatePayload {
  name: string;
  price: number;
  description: string;
  emoji: string;
  sort_order?: number;
}

export interface MenuUpdatePayload {
  name: string;
  price: number;
  description: string;
  emoji: string;
  sort_order: number;
  is_sold_out?: boolean;
}

export interface OrderItem {
  id: number;
  menu_id: number | null;
  menu_name_snapshot: string;
  unit_price_snapshot: number;
  quantity: number;
}

export interface Order {
  id: number;
  business_date: string;
  order_number: number;
  customer_nickname: string;
  channel: OrderChannel;
  payment_method: PaymentMethod;
  status: OrderStatus;
  total_amount: number;
  memo: string | null;
  created_at: string;
  updated_at: string;
  items: OrderItem[];
}

export interface OrderCreatePayload {
  channel: OrderChannel;
  payment_method: PaymentMethod;
  customer_nickname: string;
  items: { menu_id: number; quantity: number }[];
  memo?: string;
}

export interface DailySummary {
  business_date: string;
  total_orders: number;
  counts_by_status: Record<string, number>;
  counts_by_channel: Record<string, number>;
  counts_by_payment_method: Record<string, number>;
  total_revenue: number;
  canceled_amount: number;
  orders: Order[];
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  username: string;
}

export interface QueueBoardResponse {
  business_date: string;
  waiting_count: number;
  estimated_wait_minutes: number;
  avg_prep_minutes: number;
  max_active_orders: number;
  is_web_order_paused: boolean;
  web_order_available: boolean;
  web_order_block_reason: string | null;
  received_numbers: number[];
  cooking_numbers: number[];
  completed_numbers: number[];
}

export interface TruckSettings {
  is_web_order_paused: boolean;
  max_active_orders: number;
  avg_prep_minutes: number;
  updated_at: string;
}

export interface TruckSettingsUpdatePayload {
  is_web_order_paused?: boolean;
  max_active_orders?: number;
  avg_prep_minutes?: number;
}
