import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ApiError, cancelCustomerOrder, createOrder, fetchMenus, fetchQueueBoard, lookupOrder } from "../api";
import { OrderStatusStepper } from "../components/OrderStatusStepper";
import { ChannelBadge, PaymentBadge, StatusBadge } from "../components/StatusBadge";
import type { Menu, Order, PaymentMethod, QueueBoardResponse } from "../types";
import { formatCurrency, formatKstTime, getKstTodayString } from "../utils/format";

type TabType = "order" | "lookup";

const RECENT_ORDERS_KEY = "foodtruck_recent_orders_v2";
const LAST_NICKNAME_KEY = "foodtruck_last_nickname";

interface RecentOrderRef {
  number: number;
  nickname: string;
}

function loadRecentOrders(today: string): RecentOrderRef[] {
  try {
    const raw = localStorage.getItem(RECENT_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { date?: string; orders?: RecentOrderRef[] };
    if (parsed.date !== today || !Array.isArray(parsed.orders)) return [];
    return parsed.orders.filter(
      (item) =>
        typeof item?.number === "number" &&
        item.number > 0 &&
        typeof item?.nickname === "string" &&
        item.nickname.trim().length > 0
    );
  } catch {
    return [];
  }
}

function saveRecentOrder(today: string, orderNumber: number, nickname: string): RecentOrderRef[] {
  const existing = loadRecentOrders(today);
  const nextItem: RecentOrderRef = { number: orderNumber, nickname };
  const updated = [nextItem, ...existing.filter((o) => o.number !== orderNumber)].slice(0, 5);
  localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify({ date: today, orders: updated }));
  localStorage.setItem(LAST_NICKNAME_KEY, nickname);
  return updated;
}

export function CustomerPage() {
  const [activeTab, setActiveTab] = useState<TabType>("order");
  const [menus, setMenus] = useState<Menu[]>([]);
  const [loadingMenus, setLoadingMenus] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);

  const [cart, setCart] = useState<Record<number, number>>({});
  const cartRef = useRef<Record<number, number>>({});
  const [soldOutNotice, setSoldOutNotice] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CARD");
  const [customerNickname, setCustomerNickname] = useState(
    () => localStorage.getItem(LAST_NICKNAME_KEY) || ""
  );
  const [memo, setMemo] = useState("");
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  const today = getKstTodayString();
  const [recentOrders, setRecentOrders] = useState<RecentOrderRef[]>(() => loadRecentOrders(today));
  const [lookupInput, setLookupInput] = useState("");
  const [lookupNicknameInput, setLookupNicknameInput] = useState("");
  const [trackedOrder, setTrackedOrder] = useState<Order | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [justOrderedInfo, setJustOrderedInfo] = useState<RecentOrderRef | null>(null);
  const [board, setBoard] = useState<QueueBoardResponse | null>(null);
  const [cancelingOrder, setCancelingOrder] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  const loadMenus = useCallback(async () => {
    try {
      const data = await fetchMenus();
      setMenus(data);
      setMenuError(null);

      const currentCart = cartRef.current;
      const nextCart: Record<number, number> = {};
      const removedNames: string[] = [];
      let removedDeletedCount = 0;
      let cartChanged = false;

      for (const [idStr, qty] of Object.entries(currentCart)) {
        const id = Number(idStr);
        const menu = data.find((m) => m.id === id);
        if (menu && !menu.is_sold_out && qty > 0) {
          nextCart[id] = qty;
        } else {
          cartChanged = true;
          if (qty > 0) {
            if (!menu) {
              removedDeletedCount += 1;
            } else if (menu.is_sold_out) {
              removedNames.push(menu.name);
            }
          }
        }
      }

      if (cartChanged) {
        cartRef.current = nextCart;
        setCart(nextCart);
        if (removedNames.length > 0 || removedDeletedCount > 0) {
          const notice =
            removedDeletedCount > 0
              ? "방금 품절되거나 판매 종료된 메뉴가 장바구니에서 제외되었습니다."
              : `방금 품절된 메뉴(${removedNames.join(", ")})가 장바구니에서 제외되었습니다.`;
          setSoldOutNotice(notice);
          setOrderError(notice);
          if (Object.keys(nextCart).length === 0) {
            setCheckoutOpen(false);
          }
        }
      }
    } catch (err) {
      setMenuError(err instanceof ApiError ? err.message : "메뉴를 불러오지 못했습니다.");
    } finally {
      setLoadingMenus(false);
    }
  }, []);

  const loadBoard = useCallback(async () => {
    try {
      const data = await fetchQueueBoard();
      setBoard(data);
    } catch {
      // Non-critical polling error ignored
    }
  }, []);

  useEffect(() => {
    loadMenus();
    const timer = window.setInterval(loadMenus, 5000);
    return () => window.clearInterval(timer);
  }, [loadMenus]);

  useEffect(() => {
    loadBoard();
    const timer = window.setInterval(loadBoard, 4000);
    return () => window.clearInterval(timer);
  }, [loadBoard]);

  const performLookup = useCallback(
    async (orderNumber: number, nickname: string, silent = false) => {
      if (!silent) {
        setLookupLoading(true);
        setLookupError(null);
      }
      try {
        const order = await lookupOrder(orderNumber, nickname);
        setTrackedOrder(order);
        setLookupError(null);
        setCancelError(null);
      } catch (err) {
        if (!silent) {
          setTrackedOrder(null);
          setLookupError(err instanceof ApiError ? err.message : "주문 조회에 실패했습니다.");
        }
      } finally {
        if (!silent) {
          setLookupLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (activeTab !== "lookup") return;
    if (!trackedOrder) {
      if (recentOrders.length > 0 && !lookupInput && !lookupNicknameInput) {
        const latest = recentOrders[0];
        setLookupInput(String(latest.number));
        setLookupNicknameInput(latest.nickname);
        performLookup(latest.number, latest.nickname);
      }
      return;
    }
    if (trackedOrder.status === "COMPLETED" || trackedOrder.status === "CANCELED") {
      return;
    }
    const timer = window.setInterval(() => {
      performLookup(trackedOrder.order_number, trackedOrder.customer_nickname, true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activeTab, trackedOrder, recentOrders, lookupInput, lookupNicknameInput, performLookup]);

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .map(([idStr, qty]) => {
        const menu = menus.find((m) => m.id === Number(idStr));
        return menu && qty > 0 ? { menu, quantity: qty } : null;
      })
      .filter((x): x is { menu: Menu; quantity: number } => x !== null);
  }, [cart, menus]);

  const totalCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const totalAmount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.menu.price * item.quantity, 0),
    [cartItems]
  );

  const changeQty = (menu: Menu, delta: number) => {
    if (menu.is_sold_out && delta > 0) return;
    setCart((prev) => {
      const nextQty = (prev[menu.id] ?? 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[menu.id];
        return copy;
      }
      return { ...prev, [menu.id]: Math.min(nextQty, 99) };
    });
  };

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (cartItems.length === 0) return;

    const trimmedNickname = customerNickname.trim();
    if (!trimmedNickname) {
      setOrderError("주문 상태 조회 및 타인 조회 방지를 위해 닉네임을 입력해 주세요.");
      return;
    }

    setOrderError(null);
    setSubmittingOrder(true);
    try {
      const created = await createOrder(
        {
          channel: "WEB",
          payment_method: paymentMethod,
          customer_nickname: trimmedNickname,
          items: cartItems.map((item) => ({
            menu_id: item.menu.id,
            quantity: item.quantity,
          })),
          memo: memo.trim() || undefined,
        },
        false
      );

      setCart({});
      setSoldOutNotice(null);
      setMemo("");
      setCheckoutOpen(false);
      setTrackedOrder(created);
      setLookupInput(String(created.order_number));
      setLookupNicknameInput(created.customer_nickname);
      setJustOrderedInfo({ number: created.order_number, nickname: created.customer_nickname });
      setRecentOrders(
        saveRecentOrder(created.business_date, created.order_number, created.customer_nickname)
      );
      setActiveTab("lookup");
      setLookupError(null);
      setCancelError(null);
      await loadBoard();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "주문 접수에 실패했습니다.";
      setOrderError(message);
      await loadMenus();
      await loadBoard();
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const num = Number(lookupInput.trim());
    const nick = lookupNicknameInput.trim();
    if (!Number.isInteger(num) || num < 1) {
      setLookupError("1 이상의 주문번호를 입력해 주세요.");
      return;
    }
    if (!nick) {
      setLookupError("주문 시 입력한 닉네임을 입력해 주세요.");
      return;
    }
    setJustOrderedInfo(null);
    performLookup(num, nick);
  };

  const handleCustomerCancel = async () => {
    if (!trackedOrder) return;
    const confirmed = window.confirm(
      `#${trackedOrder.order_number}번 주문을 취소할까요?\n접수 대기 상태에서만 취소할 수 있습니다.`
    );
    if (!confirmed) return;

    setCancelingOrder(true);
    setCancelError(null);
    try {
      const updated = await cancelCustomerOrder(
        trackedOrder.order_number,
        trackedOrder.customer_nickname,
        trackedOrder.business_date
      );
      setTrackedOrder(updated);
      setJustOrderedInfo(null);
      await loadBoard();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "주문 취소에 실패했습니다.";
      setCancelError(msg);
      await performLookup(trackedOrder.order_number, trackedOrder.customer_nickname, true);
      await loadBoard();
    } finally {
      setCancelingOrder(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500 text-white">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-slate-900">오늘의 푸드트럭</h1>
              <p className="text-xs text-slate-500">모바일 간편 주문 · 실시간 조리 현황</p>
            </div>
          </div>
          <Link
            to="/admin"
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            운영자
          </Link>
        </div>

        <div className="mx-auto grid max-w-2xl grid-cols-2 border-t border-slate-100 px-4">
          <button
            type="button"
            onClick={() => setActiveTab("order")}
            className={`border-b-2 py-2.5 text-sm font-bold transition ${
              activeTab === "order"
                ? "border-orange-500 text-orange-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            메뉴 &amp; 주문하기
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("lookup")}
            className={`border-b-2 py-2.5 text-sm font-bold transition ${
              activeTab === "lookup"
                ? "border-orange-500 text-orange-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            주문 상태 조회
            {recentOrders.length > 0 && (
              <span className="ml-1.5 rounded-full bg-orange-100 px-1.5 py-0.5 text-[11px] text-orange-700">
                #{recentOrders[0].number}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-5">
        {board && (
          <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800">실시간 주문 현황판</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-700">
                  현재 대기 {board.waiting_count}
                  {board.max_active_orders > 0 ? ` / ${board.max_active_orders}` : ""}팀
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    board.estimated_wait_minutes === 0
                      ? "bg-emerald-100 text-emerald-700"
                      : board.estimated_wait_minutes >= 30
                      ? "bg-rose-100 text-rose-700"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {board.estimated_wait_minutes === 0
                    ? "바로 조리 가능"
                    : board.estimated_wait_minutes >= 30
                    ? `예상 약 ${board.estimated_wait_minutes}분 (혼잡)`
                    : `예상 약 ${board.estimated_wait_minutes}분`}
                </span>
              </div>
            </div>
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <div className="rounded-xl bg-blue-50 px-3 py-2">
                <span className="font-bold text-blue-800">조리 중: </span>
                <span className="font-semibold text-blue-900">
                  {board.cooking_numbers.length > 0
                    ? board.cooking_numbers.map((n) => `#${n}`).join(", ")
                    : "없음"}
                </span>
              </div>
              <div className="rounded-xl bg-emerald-50 px-3 py-2">
                <span className="font-bold text-emerald-800">픽업 대기(완료): </span>
                <span className="font-semibold text-emerald-900">
                  {board.completed_numbers.length > 0
                    ? board.completed_numbers.map((n) => `#${n}`).join(", ")
                    : "없음"}
                </span>
              </div>
            </div>
            {!board.web_order_available && board.web_order_block_reason && (
              <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p>{board.web_order_block_reason}</p>
                  <p className="mt-0.5 font-normal text-rose-700">
                    ※ 이미 접수된 주문의 상태 조회 및 접수중 취소는 정상 이용 가능합니다.
                  </p>
                </div>
              </div>
            )}
            <p className="mt-2 text-[11px] text-slate-500">
              ※ 현장 주문 우선 처리 정책으로 조리 순서가 일부 조정될 수 있으며, 10분 이상 대기한 웹 주문은 자동으로 최우선 처리됩니다.
            </p>
          </div>
        )}

        {activeTab === "order" && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">오늘의 메뉴</h2>
                <p className="text-xs text-slate-500">품절 메뉴는 주문할 수 없습니다 (5초마다 자동 갱신)</p>
              </div>
              <button
                type="button"
                onClick={loadMenus}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                새로고침
              </button>
            </div>

            {menuError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {menuError}
              </div>
            )}

            {soldOutNotice && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>{soldOutNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSoldOutNotice(null)}
                  className="rounded-lg p-1 text-amber-700 hover:bg-amber-100"
                  aria-label="알림 닫기"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {loadingMenus ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-24 animate-pulse rounded-2xl bg-slate-200" />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {menus.map((menu) => {
                  const qty = cart[menu.id] ?? 0;
                  return (
                    <div
                      key={menu.id}
                      className={`flex items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                        menu.is_sold_out
                          ? "border-slate-200 bg-slate-100 opacity-70"
                          : qty > 0
                          ? "border-orange-300 bg-orange-50/40 shadow-sm"
                          : "border-slate-200 bg-white shadow-sm"
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-2xl">
                          {menu.emoji}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-bold text-slate-900">{menu.name}</h3>
                            {menu.is_sold_out && (
                              <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                                품절
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">{menu.description}</p>
                          <p className="mt-1.5 text-sm font-extrabold text-orange-600">
                            {formatCurrency(menu.price)}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {menu.is_sold_out ? (
                          <button
                            type="button"
                            disabled
                            className="cursor-not-allowed rounded-xl bg-slate-300 px-3 py-2 text-xs font-bold text-slate-500"
                          >
                            주문 불가
                          </button>
                        ) : board && !board.web_order_available && qty === 0 ? (
                          <button
                            type="button"
                            disabled
                            className="cursor-not-allowed rounded-xl bg-slate-200 px-3 py-2 text-xs font-bold text-slate-500"
                          >
                            웹 주문 일시중단
                          </button>
                        ) : qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => changeQty(menu, 1)}
                            className="inline-flex items-center gap-1 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-orange-600"
                          >
                            <Plus className="h-4 w-4" />
                            담기
                          </button>
                        ) : (
                          <div className="flex items-center gap-2 rounded-xl border border-orange-200 bg-white p-1">
                            <button
                              type="button"
                              onClick={() => changeQty(menu, -1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                              aria-label="수량 감소"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-5 text-center text-sm font-bold text-slate-900">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => changeQty(menu, 1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500 text-white hover:bg-orange-600"
                              aria-label="수량 증가"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === "lookup" && (
          <section className="space-y-4">
            {justOrderedInfo !== null && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <p className="text-sm font-bold">
                    주문이 정상 접수되었습니다! 주문번호 #{justOrderedInfo.number}번 (
                    {justOrderedInfo.nickname}님)
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-700">
                    조리 상태가 바뀌면 이 화면에서 자동으로 업데이트됩니다.
                  </p>
                </div>
              </div>
            )}

            <form
              onSubmit={handleLookupSubmit}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <label
                htmlFor="order-number-lookup"
                className="mb-1 block text-sm font-bold text-slate-800"
              >
                주문번호 + 닉네임으로 상태 확인
              </label>
              <p className="mb-3 text-xs text-slate-500">
                타인의 주문 조회를 방지하기 위해 주문번호와 주문 시 입력한 닉네임을 함께 확인합니다.
              </p>
              <div className="grid gap-2 sm:grid-cols-5">
                <input
                  id="order-number-lookup"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder="주문번호 (예: 1)"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200 sm:col-span-2"
                />
                <input
                  id="order-nickname-lookup"
                  type="text"
                  maxLength={40}
                  value={lookupNicknameInput}
                  onChange={(e) => setLookupNicknameInput(e.target.value)}
                  placeholder="닉네임 입력"
                  className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200 sm:col-span-2"
                />
                <button
                  type="submit"
                  disabled={lookupLoading}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60 sm:col-span-1"
                >
                  <Search className="h-4 w-4" />
                  조회
                </button>
              </div>

              {recentOrders.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500">내 최근 주문:</span>
                  {recentOrders.map((item) => (
                    <button
                      key={item.number}
                      type="button"
                      onClick={() => {
                        setLookupInput(String(item.number));
                        setLookupNicknameInput(item.nickname);
                        setJustOrderedInfo(null);
                        performLookup(item.number, item.nickname);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                        trackedOrder?.order_number === item.number
                          ? "border-orange-400 bg-orange-50 text-orange-700"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      #{item.number} ({item.nickname})
                    </button>
                  ))}
                </div>
              )}
            </form>

            {lookupError && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                {lookupError}
              </div>
            )}

            {trackedOrder && (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      {trackedOrder.business_date} · {formatKstTime(trackedOrder.created_at)}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="text-3xl font-black text-slate-900">
                        #{trackedOrder.order_number}
                      </span>
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                        {trackedOrder.customer_nickname}님
                      </span>
                      <StatusBadge status={trackedOrder.status} />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      performLookup(trackedOrder.order_number, trackedOrder.customer_nickname)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    상태 갱신
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <ChannelBadge channel={trackedOrder.channel} />
                  <PaymentBadge method={trackedOrder.payment_method} />
                </div>

                <OrderStatusStepper status={trackedOrder.status} />

                {trackedOrder.status === "RECEIVED" && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-600">
                        접수 대기 상태에서만 취소 가능하며, 조리가 시작되면 취소할 수 없습니다.
                      </p>
                      <button
                        type="button"
                        onClick={handleCustomerCancel}
                        disabled={cancelingOrder}
                        className="rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        {cancelingOrder ? "취소 처리 중..." : "주문 취소하기"}
                      </button>
                    </div>
                    {cancelError && (
                      <p className="text-xs font-semibold text-rose-600">{cancelError}</p>
                    )}
                  </div>
                )}

                {trackedOrder.status === "COOKING" && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
                    조리가 시작되어 주문을 취소할 수 없습니다.
                  </div>
                )}

                <div className="border-t border-slate-100 pt-3">
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                    주문 내역
                  </h4>
                  <ul className="space-y-1.5 text-sm">
                    {trackedOrder.items.map((item) => (
                      <li key={item.id} className="flex justify-between text-slate-700">
                        <span>
                          {item.menu_name_snapshot} × {item.quantity}
                        </span>
                        <span className="font-semibold">
                          {formatCurrency(item.unit_price_snapshot * item.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {trackedOrder.memo && (
                    <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      요청사항: {trackedOrder.memo}
                    </p>
                  )}
                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-base font-extrabold text-slate-900">
                    <span>총 주문 금액</span>
                    <span className="text-orange-600">
                      {formatCurrency(trackedOrder.total_amount)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {activeTab === "order" && totalCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500">총 {totalCount}개 선택</p>
              <p className="text-lg font-extrabold text-slate-900">{formatCurrency(totalAmount)}</p>
            </div>
            <button
              type="button"
              disabled={Boolean(board && !board.web_order_available)}
              onClick={() => {
                setOrderError(null);
                setCheckoutOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
            >
              <ShoppingBag className="h-4 w-4" />
              {board && !board.web_order_available ? "웹 주문 일시중단" : "주문 확인하기"}
            </button>
          </div>
        </div>
      )}

      {checkoutOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">주문 확인 및 접수</h3>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitOrder} className="space-y-4">
              <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3">
                {cartItems.map(({ menu, quantity }) => (
                  <div key={menu.id} className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-800">
                      {menu.emoji} {menu.name} × {quantity}
                    </span>
                    <span className="font-bold text-slate-900">
                      {formatCurrency(menu.price * quantity)}
                    </span>
                  </div>
                ))}
              </div>

              {board && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                    !board.web_order_available
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : (board.waiting_count + 1) * board.avg_prep_minutes >= 30
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : "border-slate-200 bg-slate-50 text-slate-700"
                  }`}
                >
                  {!board.web_order_available
                    ? board.web_order_block_reason
                    : `현재 대기 ${board.waiting_count}팀 · 지금 주문 시 예상 대기 약 ${(board.waiting_count + 1) * board.avg_prep_minutes}분`}
                </div>
              )}

              <div>
                <p className="mb-2 text-xs font-bold text-slate-700">
                  결제 방식 선택 (MVP 흐름 시뮬레이션 · 실제 결제 미연동)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: "CARD", label: "카드결제" },
                      { value: "TRANSFER", label: "계좌이체" },
                      { value: "PAY_AT_COUNTER", label: "현장결제" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPaymentMethod(opt.value)}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                        paymentMethod === opt.value
                          ? "border-orange-500 bg-orange-50 text-orange-700 ring-2 ring-orange-200"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="order-nickname">
                  주문자 닉네임 (필수 · 상태 조회 시 본인 확인용)
                </label>
                <input
                  id="order-nickname"
                  type="text"
                  maxLength={40}
                  value={customerNickname}
                  onChange={(e) => setCustomerNickname(e.target.value)}
                  placeholder="예: 민제 / 휴대폰 뒤 4자리"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  required
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  다른 사람이 내 주문 내역을 조회하지 못하도록 닉네임을 함께 확인합니다.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="order-memo">
                  요청사항 (선택)
                </label>
                <input
                  id="order-memo"
                  type="text"
                  maxLength={200}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="예: 고수 빼주세요 / 소스 따로 주세요"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                />
              </div>

              {orderError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                  {orderError}
                </div>
              )}

              <button
                type="submit"
                disabled={
                  submittingOrder ||
                  cartItems.length === 0 ||
                  Boolean(board && !board.web_order_available)
                }
                className="w-full rounded-xl bg-orange-500 py-3.5 text-sm font-extrabold text-white shadow-sm hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
              >
                {board && !board.web_order_available
                  ? "웹 주문 일시중단"
                  : submittingOrder
                  ? "주문 접수 중..."
                  : `${formatCurrency(totalAmount)} 주문 접수하기`}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
