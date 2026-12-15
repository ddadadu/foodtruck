import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Download,
  LogOut,
  Minus,
  PackageX,
  Plus,
  RefreshCw,
  ShoppingCart,
  Truck,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  ApiError,
  createOrder,
  fetchAdminMe,
  fetchDailySummary,
  fetchMenus,
  fetchOrders,
  getStoredToken,
  setStoredToken,
  setUnauthorizedHandler,
  updateMenuSoldOut,
  updateOrderStatus,
} from "../api";
import { AdminLoginForm } from "../components/AdminLoginForm";
import { ChannelBadge, PaymentBadge, StatusBadge } from "../components/StatusBadge";
import type {
  DailySummary,
  Menu,
  Order,
  OrderChannel,
  OrderStatus,
  PaymentMethod,
} from "../types";
import {
  downloadSummaryCsv,
  formatCurrency,
  formatKstTime,
  getKstTodayString,
  PAYMENT_LABELS,
  STATUS_LABELS,
} from "../utils/format";

type AdminTab = "queue" | "pos" | "menus" | "summary";
type QueueStatusFilter = "ACTIVE" | "ALL" | OrderStatus;
type QueueChannelFilter = "ALL" | OrderChannel;

export function AdminPage() {
  const [authChecked, setAuthChecked] = useState(false);
  const [adminUser, setAdminUser] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>("queue");

  const [menus, setMenus] = useState<Menu[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>("ACTIVE");
  const [channelFilter, setChannelFilter] = useState<QueueChannelFilter>("ALL");
  const [actionError, setActionError] = useState<string | null>(null);

  // POS state
  const [posCart, setPosCart] = useState<Record<number, number>>({});
  const [posPayment, setPosPayment] = useState<PaymentMethod>("CARD");
  const [posMemo, setPosMemo] = useState("");
  const [posSubmitting, setPosSubmitting] = useState(false);
  const [posSuccessOrder, setPosSuccessOrder] = useState<Order | null>(null);

  // Summary state
  const [summaryDate, setSummaryDate] = useState<string>(() => getKstTodayString());
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const handleLogout = useCallback(() => {
    setStoredToken(null);
    setAdminUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleLogout);
    return () => setUnauthorizedHandler(null);
  }, [handleLogout]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    fetchAdminMe()
      .then((res) => setAdminUser(res.username))
      .catch(() => {
        setStoredToken(null);
        setAdminUser(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  const refreshQueueAndMenus = useCallback(async () => {
    if (!adminUser) return;
    try {
      const [menuData, orderData] = await Promise.all([fetchMenus(), fetchOrders()]);
      setMenus(menuData);
      setOrders(orderData);
      setActionError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status !== 401) {
        setActionError(err.message);
      }
    }
  }, [adminUser]);

  const loadSummary = useCallback(
    async (dateStr: string) => {
      if (!adminUser) return;
      setSummaryLoading(true);
      try {
        const data = await fetchDailySummary(dateStr);
        setSummary(data);
        setActionError(null);
      } catch (err) {
        if (err instanceof ApiError && err.status !== 401) {
          setActionError(err.message);
        }
      } finally {
        setSummaryLoading(false);
      }
    },
    [adminUser]
  );

  useEffect(() => {
    if (!adminUser) return;
    refreshQueueAndMenus();
    const timer = window.setInterval(refreshQueueAndMenus, 3000);
    return () => window.clearInterval(timer);
  }, [adminUser, refreshQueueAndMenus]);

  useEffect(() => {
    if (adminUser && activeTab === "summary") {
      loadSummary(summaryDate);
    }
  }, [adminUser, activeTab, summaryDate, loadSummary]);

  const statusCounts = useMemo(() => {
    const counts = { RECEIVED: 0, COOKING: 0, COMPLETED: 0, CANCELED: 0 };
    for (const o of orders) {
      counts[o.status] += 1;
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (channelFilter !== "ALL" && o.channel !== channelFilter) return false;
      if (statusFilter === "ACTIVE") {
        return o.status === "RECEIVED" || o.status === "COOKING";
      }
      if (statusFilter !== "ALL" && o.status !== statusFilter) return false;
      return true;
    });
  }, [orders, statusFilter, channelFilter]);

  const posCartItems = useMemo(() => {
    return Object.entries(posCart)
      .map(([idStr, qty]) => {
        const menu = menus.find((m) => m.id === Number(idStr));
        return menu && qty > 0 && !menu.is_sold_out ? { menu, quantity: qty } : null;
      })
      .filter((x): x is { menu: Menu; quantity: number } => x !== null);
  }, [posCart, menus]);

  const posTotalAmount = useMemo(
    () => posCartItems.reduce((sum, item) => sum + item.menu.price * item.quantity, 0),
    [posCartItems]
  );

  const handleStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    if (nextStatus === "CANCELED") {
      const confirmed = window.confirm(`#${order.order_number}번 주문을 취소 처리할까요?`);
      if (!confirmed) return;
    }
    try {
      await updateOrderStatus(order.id, nextStatus);
      await refreshQueueAndMenus();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "상태 변경에 실패했습니다.");
    }
  };

  const handleToggleSoldOut = async (menu: Menu) => {
    try {
      await updateMenuSoldOut(menu.id, !menu.is_sold_out);
      await refreshQueueAndMenus();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "품절 상태 변경에 실패했습니다.");
    }
  };

  const changePosQty = (menu: Menu, delta: number) => {
    if (menu.is_sold_out && delta > 0) return;
    setPosCart((prev) => {
      const next = (prev[menu.id] ?? 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[menu.id];
        return copy;
      }
      return { ...prev, [menu.id]: Math.min(next, 99) };
    });
  };

  const handlePosSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (posCartItems.length === 0) return;
    setPosSubmitting(true);
    setActionError(null);
    try {
      const created = await createOrder(
        {
          channel: "ONSITE",
          payment_method: posPayment,
          items: posCartItems.map((i) => ({ menu_id: i.menu.id, quantity: i.quantity })),
          memo: posMemo.trim() || undefined,
        },
        true
      );
      setPosCart({});
      setPosMemo("");
      setPosSuccessOrder(created);
      await refreshQueueAndMenus();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "현장 주문 접수에 실패했습니다.");
    } finally {
      setPosSubmitting(false);
    }
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm text-slate-500">
        운영자 인증 상태 확인 중...
      </div>
    );
  }

  if (!adminUser) {
    return <AdminLoginForm onSuccess={(username) => setAdminUser(username)} />;
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-slate-900">푸드트럭 운영자 콘솔</h1>
              <p className="text-xs text-slate-500">
                영업일 {getKstTodayString()} · 로그인: {adminUser} · 3초 자동 동기화
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                refreshQueueAndMenus();
                if (activeTab === "summary") loadSummary(summaryDate);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              새로고침
            </button>
            <Link
              to="/"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              손님 화면
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              로그아웃
            </button>
          </div>
        </div>

        <nav className="mx-auto grid max-w-6xl grid-cols-4 border-t border-slate-100 px-4">
          {(
            [
              {
                id: "queue",
                label: `주문 관리 (${statusCounts.RECEIVED + statusCounts.COOKING})`,
                icon: ClipboardList,
              },
              { id: "pos", label: "현장 주문(POS)", icon: ShoppingCart },
              { id: "menus", label: "메뉴 / 품절", icon: PackageX },
              { id: "summary", label: "마감 내역", icon: CheckCircle2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-bold transition sm:text-sm ${
                  active
                    ? "border-orange-500 text-orange-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        {actionError && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            {actionError}
          </div>
        )}

        {activeTab === "queue" && (
          <section className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(["RECEIVED", "COOKING", "COMPLETED", "CANCELED"] as const).map((st) => (
                <div key={st} className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-xs font-medium text-slate-500">{STATUS_LABELS[st]}</p>
                  <p className="mt-1 text-2xl font-black text-slate-900">{statusCounts[st]}건</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: "ACTIVE", label: "진행중(접수+조리중)" },
                    { key: "ALL", label: "전체" },
                    { key: "RECEIVED", label: "접수" },
                    { key: "COOKING", label: "조리중" },
                    { key: "COMPLETED", label: "완료" },
                    { key: "CANCELED", label: "취소" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setStatusFilter(f.key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      statusFilter === f.key
                        ? "bg-orange-500 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex gap-1.5">
                {(
                  [
                    { key: "ALL", label: "전체 경로" },
                    { key: "WEB", label: "웹 주문" },
                    { key: "ONSITE", label: "현장 주문" },
                  ] as const
                ).map((ch) => (
                  <button
                    key={ch.key}
                    type="button"
                    onClick={() => setChannelFilter(ch.key)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                      channelFilter === ch.key
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-sm text-slate-500">
                해당 조건의 주문이 없습니다.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {filteredOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-2xl font-black text-slate-900">
                            #{order.order_number}
                          </span>
                          <StatusBadge status={order.status} />
                          <ChannelBadge channel={order.channel} />
                          <PaymentBadge method={order.payment_method} />
                        </div>
                        <span className="text-xs font-medium text-slate-400">
                          {formatKstTime(order.created_at)}
                        </span>
                      </div>

                      <ul className="mt-3 space-y-1 rounded-xl bg-slate-50 p-3 text-sm">
                        {order.items.map((item) => (
                          <li key={item.id} className="flex justify-between font-medium text-slate-800">
                            <span>
                              {item.menu_name_snapshot} × {item.quantity}
                            </span>
                            <span>{formatCurrency(item.unit_price_snapshot * item.quantity)}</span>
                          </li>
                        ))}
                      </ul>

                      {order.memo && (
                        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                          메모: {order.memo}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <span className="text-base font-extrabold text-slate-900">
                        {formatCurrency(order.total_amount)}
                      </span>

                      <div className="flex flex-wrap gap-1.5">
                        {order.status === "RECEIVED" && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order, "COOKING")}
                              className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                            >
                              조리 시작 →
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order, "CANCELED")}
                              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                            >
                              취소
                            </button>
                          </>
                        )}

                        {order.status === "COOKING" && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order, "RECEIVED")}
                              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              접수로
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order, "COMPLETED")}
                              className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              조리 완료 ✓
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order, "CANCELED")}
                              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                            >
                              취소
                            </button>
                          </>
                        )}

                        {order.status === "COMPLETED" && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(order, "COOKING")}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            조리중으로 되돌리기
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === "pos" && (
          <section className="grid gap-5 lg:grid-cols-3">
            <div className="space-y-3 lg:col-span-2">
              {posSuccessOrder && (
                <div className="flex items-center justify-between rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
                  <div>
                    <p className="text-sm font-extrabold text-emerald-900">
                      현장 주문 #{posSuccessOrder.order_number}번 접수 완료!
                    </p>
                    <p className="text-xs text-emerald-700">
                      손님에게 #{posSuccessOrder.order_number}번을 안내해 주세요. (웹/현장 통합 번호)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("queue")}
                    className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    대기열 보기
                  </button>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                {menus.map((menu) => {
                  const qty = posCart[menu.id] ?? 0;
                  return (
                    <button
                      key={menu.id}
                      type="button"
                      disabled={menu.is_sold_out}
                      onClick={() => changePosQty(menu, 1)}
                      className={`flex items-center justify-between rounded-2xl border p-4 text-left transition ${
                        menu.is_sold_out
                          ? "cursor-not-allowed border-slate-200 bg-slate-200/70 opacity-60"
                          : qty > 0
                          ? "border-orange-500 bg-orange-50 ring-2 ring-orange-200"
                          : "border-slate-200 bg-white hover:border-orange-300"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{menu.emoji}</span>
                        <div>
                          <p className="font-bold text-slate-900">{menu.name}</p>
                          <p className="text-sm font-extrabold text-orange-600">
                            {formatCurrency(menu.price)}
                          </p>
                        </div>
                      </div>
                      {menu.is_sold_out ? (
                        <span className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white">
                          품절
                        </span>
                      ) : qty > 0 ? (
                        <span className="rounded-full bg-orange-500 px-3 py-1 text-sm font-black text-white">
                          {qty}
                        </span>
                      ) : (
                        <Plus className="h-5 w-5 text-slate-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handlePosSubmit}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-slate-900">현장 주문 장바구니</h2>
                  {posCartItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPosCart({})}
                      className="text-xs font-semibold text-slate-500 hover:text-rose-600"
                    >
                      비우기
                    </button>
                  )}
                </div>

                {posCartItems.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 py-8 text-center text-xs text-slate-500">
                    왼쪽 메뉴를 눌러 현장 주문을 추가하세요.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {posCartItems.map(({ menu, quantity }) => (
                      <div
                        key={menu.id}
                        className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
                      >
                        <div>
                          <p className="text-sm font-bold text-slate-800">{menu.name}</p>
                          <p className="text-xs text-slate-500">
                            {formatCurrency(menu.price * quantity)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => changePosQty(menu, -1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-5 text-center text-sm font-bold">{quantity}</span>
                          <button
                            type="button"
                            onClick={() => changePosQty(menu, 1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <p className="mb-2 text-xs font-bold text-slate-700">현장 결제 확인 방식</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["CARD", "TRANSFER", "PAY_AT_COUNTER"] as const).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPosPayment(method)}
                        className={`rounded-xl border px-2 py-2 text-xs font-bold ${
                          posPayment === method
                            ? "border-orange-500 bg-orange-50 text-orange-700"
                            : "border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        {PAYMENT_LABELS[method]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="pos-memo">
                    메모 (선택)
                  </label>
                  <input
                    id="pos-memo"
                    type="text"
                    maxLength={200}
                    value={posMemo}
                    onChange={(e) => setPosMemo(e.target.value)}
                    placeholder="예: 단골 손님 / 소스 추가"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <div className="mb-3 flex items-center justify-between text-base font-extrabold">
                  <span>총 금액</span>
                  <span className="text-orange-600">{formatCurrency(posTotalAmount)}</span>
                </div>
                <button
                  type="submit"
                  disabled={posCartItems.length === 0 || posSubmitting}
                  className="w-full rounded-xl bg-orange-500 py-3.5 text-sm font-extrabold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {posSubmitting ? "접수 중..." : "현장 주문 접수 + 번호 발급"}
                </button>
              </div>
            </form>
          </section>
        )}

        {activeTab === "menus" && (
          <section className="space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h2 className="text-base font-extrabold text-slate-900">메뉴 판매 · 품절 관리</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                품절로 전환하면 손님 웹 화면과 현장 POS에서 즉시 주문이 차단되며, 서버 재시작 후에도 유지됩니다.
              </p>
            </div>

            <div className="space-y-2.5">
              {menus.map((menu) => (
                <div
                  key={menu.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">{menu.emoji}</span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-slate-900">{menu.name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                            menu.is_sold_out
                              ? "bg-rose-100 text-rose-700"
                              : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {menu.is_sold_out ? "품절" : "판매중"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {formatCurrency(menu.price)} · {menu.description}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleSoldOut(menu)}
                    className={`rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                      menu.is_sold_out
                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                        : "bg-rose-600 text-white hover:bg-rose-700"
                    }`}
                  >
                    {menu.is_sold_out ? "판매 재개하기" : "품절 처리하기"}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {activeTab === "summary" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">영업 종료 후 일일 마감 내역</h2>
                <p className="text-xs text-slate-500">
                  당일 받은 모든 웹/현장 주문과 각 주문의 최종 상태를 확인합니다.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={summaryDate}
                  onChange={(e) => setSummaryDate(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                />
                {summary && summary.orders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => downloadSummaryCsv(summary.business_date, summary.orders)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV 다운로드
                  </button>
                )}
              </div>
            </div>

            {summaryLoading || !summary ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-sm text-slate-500">
                마감 내역을 불러오는 중...
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">총 주문 건수</p>
                    <p className="mt-1 text-2xl font-black text-slate-900">
                      {summary.total_orders}건
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      웹 {summary.counts_by_channel.WEB ?? 0}건 · 현장{" "}
                      {summary.counts_by_channel.ONSITE ?? 0}건
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">최종 매출 합계 (취소 제외)</p>
                    <p className="mt-1 text-2xl font-black text-orange-600">
                      {formatCurrency(summary.total_revenue)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      취소 금액: {formatCurrency(summary.canceled_amount)}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">최종 상태별 건수</p>
                    <p className="mt-2 text-xs font-semibold text-slate-700">
                      완료 {summary.counts_by_status.COMPLETED ?? 0} · 조리중{" "}
                      {summary.counts_by_status.COOKING ?? 0} · 접수{" "}
                      {summary.counts_by_status.RECEIVED ?? 0} · 취소{" "}
                      {summary.counts_by_status.CANCELED ?? 0}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">결제 방식별 건수</p>
                    <p className="mt-2 text-xs font-semibold text-slate-700">
                      카드 {summary.counts_by_payment_method.CARD ?? 0} · 이체{" "}
                      {summary.counts_by_payment_method.TRANSFER ?? 0} · 현장{" "}
                      {summary.counts_by_payment_method.PAY_AT_COUNTER ?? 0}
                    </p>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                        <tr>
                          <th className="px-4 py-3">주문번호</th>
                          <th className="px-4 py-3">접수시각</th>
                          <th className="px-4 py-3">경로</th>
                          <th className="px-4 py-3">결제</th>
                          <th className="px-4 py-3">주문 내역</th>
                          <th className="px-4 py-3">금액</th>
                          <th className="px-4 py-3">최종 상태</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {summary.orders.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                              {summary.business_date}에 접수된 주문이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          summary.orders.map((order) => (
                            <tr key={order.id} className="hover:bg-slate-50">
                              <td className="px-4 py-3 font-black text-slate-900">
                                #{order.order_number}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-500">
                                {formatKstTime(order.created_at)}
                              </td>
                              <td className="px-4 py-3">
                                <ChannelBadge channel={order.channel} />
                              </td>
                              <td className="px-4 py-3">
                                <PaymentBadge method={order.payment_method} />
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-700">
                                {order.items
                                  .map((i) => `${i.menu_name_snapshot}×${i.quantity}`)
                                  .join(", ")}
                              </td>
                              <td className="px-4 py-3 font-bold text-slate-900">
                                {formatCurrency(order.total_amount)}
                              </td>
                              <td className="px-4 py-3">
                                <StatusBadge status={order.status} />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
