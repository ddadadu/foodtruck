import type {
  DailySummary,
  HealthResponse,
  LoginResponse,
  Menu,
  MenuCreatePayload,
  MenuUpdatePayload,
  Order,
  OrderChannel,
  OrderCreatePayload,
  OrderStatus,
  QueueBoardResponse,
  TruckSettings,
  TruckSettingsUpdatePayload,
} from "./types";

const TOKEN_STORAGE_KEY = "foodtruck_admin_token";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  requireAuth = false
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (requireAuth) {
    const token = getStoredToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const response = await fetch(path, { ...options, headers });
  if (!response.ok) {
    let message = `요청 처리 중 오류가 발생했습니다. (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data?.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail.length > 0) {
        message = data.detail[0]?.msg || message;
      }
    } catch {
      // Ignore JSON parsing failure
    }

    if (response.status === 401 && requireAuth && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError(message, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/api/health");
}

export function fetchMenus(): Promise<Menu[]> {
  return request<Menu[]>("/api/menus");
}

export function loginAdmin(username: string, password: string): Promise<LoginResponse> {
  return request<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function fetchAdminMe(): Promise<{ username: string }> {
  return request<{ username: string }>("/api/auth/me", {}, true);
}

export function updateMenuSoldOut(menuId: number, isSoldOut: boolean): Promise<Menu> {
  return request<Menu>(
    `/api/menus/${menuId}/sold-out`,
    {
      method: "PATCH",
      body: JSON.stringify({ is_sold_out: isSoldOut }),
    },
    true
  );
}

export function createMenu(payload: MenuCreatePayload): Promise<Menu> {
  return request<Menu>(
    "/api/menus",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    true
  );
}

export function updateMenu(menuId: number, payload: MenuUpdatePayload): Promise<Menu> {
  return request<Menu>(
    `/api/menus/${menuId}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
    true
  );
}

export function deleteMenu(menuId: number): Promise<{ deleted_id: number; name: string }> {
  return request<{ deleted_id: number; name: string }>(
    `/api/menus/${menuId}`,
    {
      method: "DELETE",
    },
    true
  );
}

export function createOrder(payload: OrderCreatePayload, asAdmin = false): Promise<Order> {
  return request<Order>(
    "/api/orders",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    asAdmin
  );
}

export function lookupOrder(
  orderNumber: number,
  nickname: string,
  date?: string
): Promise<Order> {
  const params = new URLSearchParams({
    order_number: String(orderNumber),
    nickname: nickname.trim(),
  });
  if (date) params.set("date", date);
  return request<Order>(`/api/orders/lookup?${params.toString()}`);
}

export function fetchOrders(filters?: {
  date?: string;
  status?: OrderStatus;
  channel?: OrderChannel;
  sort?: "onsite_first" | "fifo";
}): Promise<Order[]> {
  const params = new URLSearchParams();
  if (filters?.date) params.set("date", filters.date);
  if (filters?.status) params.set("status", filters.status);
  if (filters?.channel) params.set("channel", filters.channel);
  if (filters?.sort) params.set("sort", filters.sort);
  const query = params.toString();
  return request<Order[]>(`/api/orders${query ? `?${query}` : ""}`, {}, true);
}

export function updateOrderStatus(orderId: number, status: OrderStatus): Promise<Order> {
  return request<Order>(
    `/api/orders/${orderId}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
    true
  );
}

export function fetchDailySummary(date?: string): Promise<DailySummary> {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  const query = params.toString();
  return request<DailySummary>(`/api/orders/summary${query ? `?${query}` : ""}`, {}, true);
}

export function fetchQueueBoard(): Promise<QueueBoardResponse> {
  return request<QueueBoardResponse>("/api/orders/board");
}

export function cancelCustomerOrder(
  orderNumber: number,
  nickname: string,
  date?: string
): Promise<Order> {
  return request<Order>("/api/orders/cancel", {
    method: "POST",
    body: JSON.stringify({
      order_number: orderNumber,
      nickname: nickname.trim(),
      ...(date ? { date } : {}),
    }),
  });
}

export function fetchTruckSettings(): Promise<TruckSettings> {
  return request<TruckSettings>("/api/settings");
}

export function updateTruckSettings(payload: TruckSettingsUpdatePayload): Promise<TruckSettings> {
  return request<TruckSettings>(
    "/api/settings",
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    true
  );
}
