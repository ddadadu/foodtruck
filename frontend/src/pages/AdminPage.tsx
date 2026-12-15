import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Download,
  LogOut,
  Minus,
  PackageX,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  ApiError,
  createMenu,
  createOrder,
  deleteMenu,
  fetchAdminMe,
  fetchDailySummary,
  fetchMenus,
  fetchOrders,
  fetchTruckSettings,
  getStoredToken,
  setStoredToken,
  setUnauthorizedHandler,
  updateMenu,
  updateMenuSoldOut,
  updateOrderStatus,
  updateTruckSettings,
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
  TruckSettings,
} from "../types";
import {
  downloadSummaryCsv,
  formatCurrency,
  formatElapsedWait,
  formatKstTime,
  getKstTodayString,
  PAYMENT_LABELS,
  STATUS_LABELS,
} from "../utils/format";

type AdminTab = "queue" | "pos" | "menus" | "summary";
type QueueStatusFilter = "ACTIVE" | "ALL" | OrderStatus;
type QueueChannelFilter = "ALL" | OrderChannel;
type QueueSortMode = "onsite_first" | "fifo";

const MENU_EMOJI_PRESETS = ["🌮", "🌭", "🍢", "🍟", "🍋", "🍔", "🍕", "🍗", "🥤", "🧇", "🍜", "🍧", "🍽️"];

export function AdminPage() {
  const [authChecked, setAuthChecked] = useState(false);
  const [adminUser, setAdminUser] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>("queue");

  const [menus, setMenus] = useState<Menu[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>("ACTIVE");
  const [channelFilter, setChannelFilter] = useState<QueueChannelFilter>("ALL");
  const [sortMode, setSortMode] = useState<QueueSortMode>("onsite_first");
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Truck surge settings state
  const [truckSettings, setTruckSettings] = useState<TruckSettings | null>(null);
  const [limitInput, setLimitInput] = useState("20");
  const [prepInput, setPrepInput] = useState("3");
  const [settingsInitialized, setSettingsInitialized] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // POS state
  const [posCart, setPosCart] = useState<Record<number, number>>({});
  const [posPayment, setPosPayment] = useState<PaymentMethod>("CARD");
  const [posNickname, setPosNickname] = useState("");
  const [posMemo, setPosMemo] = useState("");
  const [posSubmitting, setPosSubmitting] = useState(false);
  const [posSuccessOrder, setPosSuccessOrder] = useState<Order | null>(null);

  // Summary state
  const [summaryDate, setSummaryDate] = useState<string>(() => getKstTodayString());
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  // Menu CRUD modal state
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [editingMenu, setEditingMenu] = useState<Menu | null>(null);
  const [menuName, setMenuName] = useState("");
  const [menuPrice, setMenuPrice] = useState("");
  const [menuDescription, setMenuDescription] = useState("");
  const [menuEmoji, setMenuEmoji] = useState("🍽️");
  const [menuSortOrder, setMenuSortOrder] = useState("1");
  const [menuSubmitting, setMenuSubmitting] = useState(false);
  const [menuFormError, setMenuFormError] = useState<string | null>(null);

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
      const [menuData, orderData, cfgData] = await Promise.all([
        fetchMenus(),
        fetchOrders({ sort: sortMode }),
        fetchTruckSettings(),
      ]);
      setMenus(menuData);
      setOrders(orderData);
      setTruckSettings(cfgData);
      if (!settingsInitialized) {
        setLimitInput(String(cfgData.max_active_orders));
        setPrepInput(String(cfgData.avg_prep_minutes));
        setSettingsInitialized(true);
      }
      setActionError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status !== 401) {
        setActionError(err.message);
      }
    }
  }, [adminUser, sortMode, settingsInitialized]);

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
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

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

  const handleToggleWebPause = async () => {
    if (!truckSettings) return;
    setSettingsSaving(true);
    setSettingsNotice(null);
    setActionError(null);
    try {
      const updated = await updateTruckSettings({
        is_web_order_paused: !truckSettings.is_web_order_paused,
      });
      setTruckSettings(updated);
      setSettingsNotice(
        updated.is_web_order_paused
          ? "웹 주문 접수를 일시 중지했습니다. (현장 POS는 계속 가능)"
          : "웹 주문 접수를 재개했습니다."
      );
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "웹 주문 제어 변경에 실패했습니다.");
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    const parsedLimit = Number(limitInput);
    const parsedPrep = Number(prepInput);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 0 || parsedLimit > 200) {
      setActionError("동시 미완료 상한은 0 이상 200 이하의 정수로 입력해 주세요. (0 = 무제한)");
      return;
    }
    if (!Number.isInteger(parsedPrep) || parsedPrep < 1 || parsedPrep > 60) {
      setActionError("건당 평균 조리시간은 1분 이상 60분 이하의 정수로 입력해 주세요.");
      return;
    }

    setSettingsSaving(true);
    setSettingsNotice(null);
    setActionError(null);
    try {
      const updated = await updateTruckSettings({
        max_active_orders: parsedLimit,
        avg_prep_minutes: parsedPrep,
      });
      setTruckSettings(updated);
      setLimitInput(String(updated.max_active_orders));
      setPrepInput(String(updated.avg_prep_minutes));
      setSettingsNotice("폭주 방지 설정이 저장되었습니다.");
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "설정 저장에 실패했습니다.");
    } finally {
      setSettingsSaving(false);
    }
  };

  const openCreateMenuModal = () => {
    const nextSort = menus.reduce((max, m) => Math.max(max, m.sort_order), 0) + 1;
    setEditingMenu(null);
    setMenuName("");
    setMenuPrice("");
    setMenuDescription("");
    setMenuEmoji("🍽️");
    setMenuSortOrder(String(nextSort));
    setMenuFormError(null);
    setMenuModalOpen(true);
  };

  const openEditMenuModal = (menu: Menu) => {
    setEditingMenu(menu);
    setMenuName(menu.name);
    setMenuPrice(String(menu.price));
    setMenuDescription(menu.description);
    setMenuEmoji(menu.emoji);
    setMenuSortOrder(String(menu.sort_order));
    setMenuFormError(null);
    setMenuModalOpen(true);
  };

  const handleMenuFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = menuName.trim();
    const parsedPrice = Number(menuPrice);
    const parsedSort = Number(menuSortOrder);

    if (!trimmedName) {
      setMenuFormError("메뉴 이름을 입력해 주세요.");
      return;
    }
    if (!Number.isInteger(parsedPrice) || parsedPrice < 0 || parsedPrice > 1000000) {
      setMenuFormError("가격은 0원 이상 1,000,000원 이하의 정수로 입력해 주세요.");
      return;
    }
    if (!Number.isInteger(parsedSort) || parsedSort < 0 || parsedSort > 9999) {
      setMenuFormError("정렬 순서는 0 이상의 정수로 입력해 주세요.");
      return;
    }

    setMenuSubmitting(true);
    setMenuFormError(null);
    try {
      if (editingMenu) {
        await updateMenu(editingMenu.id, {
          name: trimmedName,
          price: parsedPrice,
          description: menuDescription.trim(),
          emoji: menuEmoji.trim() || "🍽️",
          sort_order: parsedSort,
        });
      } else {
        await createMenu({
          name: trimmedName,
          price: parsedPrice,
          description: menuDescription.trim(),
          emoji: menuEmoji.trim() || "🍽️",
          sort_order: parsedSort,
        });
      }
      setMenuModalOpen(false);
      await refreshQueueAndMenus();
    } catch (err) {
      setMenuFormError(err instanceof ApiError ? err.message : "메뉴 저장에 실패했습니다.");
    } finally {
      setMenuSubmitting(false);
    }
  };

  const handleDeleteMenu = async (menu: Menu) => {
    const confirmed = window.confirm(
      `'${menu.name}' 메뉴를 삭제할까요?\n기존 주문 내역과 마감 매출 기록은 그대로 유지됩니다.`
    );
    if (!confirmed) return;

    try {
      await deleteMenu(menu.id);
      setPosCart((prev) => {
        if (!(menu.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[menu.id];
        return copy;
      });
      await refreshQueueAndMenus();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "메뉴 삭제에 실패했습니다.");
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
    const trimmedNickname = posNickname.trim();
    if (!trimmedNickname) {
      setActionError("현장 주문 손님 닉네임을 입력해 주세요. (상태 조회 확인용)");
      return;
    }

    setPosSubmitting(true);
    setActionError(null);
    try {
      const created = await createOrder(
        {
          channel: "ONSITE",
          payment_method: posPayment,
          customer_nickname: trimmedNickname,
          items: posCartItems.map((i) => ({ menu_id: i.menu.id, quantity: i.quantity })),
          memo: posMemo.trim() || undefined,
        },
        true
      );
      setPosCart({});
      setPosNickname("");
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
            {truckSettings && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-extrabold text-slate-900">
                        웹 주문 접수 제어 (폭주 방지)
                      </h2>
                      {truckSettings.is_web_order_paused ? (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                          웹 주문 수동 중지됨
                        </span>
                      ) : truckSettings.max_active_orders > 0 &&
                        statusCounts.RECEIVED + statusCounts.COOKING >=
                          truckSettings.max_active_orders ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                          상한 도달 자동 제한 ({statusCounts.RECEIVED + statusCounts.COOKING}/
                          {truckSettings.max_active_orders}건)
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                          웹 주문 접수중 ({statusCounts.RECEIVED + statusCounts.COOKING}
                          {truckSettings.max_active_orders > 0
                            ? `/${truckSettings.max_active_orders}`
                            : ""}
                          건)
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      진행 중(접수+조리중) 건수가 상한에 도달하거나 수동 중지 시 웹 주문만 제한되며, 현장 POS는 항상 접수됩니다.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={settingsSaving}
                    onClick={handleToggleWebPause}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white transition disabled:opacity-60 ${
                      truckSettings.is_web_order_paused
                        ? "bg-emerald-600 hover:bg-emerald-700"
                        : "bg-rose-600 hover:bg-rose-700"
                    }`}
                  >
                    {truckSettings.is_web_order_paused ? (
                      <>
                        <PlayCircle className="h-4 w-4" />
                        웹 주문 재개
                      </>
                    ) : (
                      <>
                        <PauseCircle className="h-4 w-4" />
                        웹 주문 일시중지
                      </>
                    )}
                  </button>
                </div>

                <form
                  onSubmit={handleSaveSettings}
                  className="mt-3 flex flex-wrap items-end gap-2.5 border-t border-slate-100 pt-3"
                >
                  <div>
                    <label
                      htmlFor="wip-limit-input"
                      className="mb-1 block text-[11px] font-bold text-slate-600"
                    >
                      동시 미완료 상한 (0=무제한)
                    </label>
                    <input
                      id="wip-limit-input"
                      type="number"
                      min={0}
                      max={200}
                      value={limitInput}
                      onChange={(e) => setLimitInput(e.target.value)}
                      className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="prep-minutes-input"
                      className="mb-1 block text-[11px] font-bold text-slate-600"
                    >
                      건당 평균 조리시간(분)
                    </label>
                    <input
                      id="prep-minutes-input"
                      type="number"
                      min={1}
                      max={60}
                      value={prepInput}
                      onChange={(e) => setPrepInput(e.target.value)}
                      className="w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={settingsSaving}
                    className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    설정 저장
                  </button>
                  {settingsNotice && (
                    <span className="text-xs font-semibold text-emerald-700">{settingsNotice}</span>
                  )}
                </form>
              </div>
            )}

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

              <div className="flex flex-wrap gap-1.5">
                <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  {(
                    [
                      { key: "onsite_first", label: "현장 우선 (10분 지연 승격)" },
                      { key: "fifo", label: "접수순(FIFO)" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.key}
                      type="button"
                      onClick={() => setSortMode(mode.key)}
                      className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                        sortMode === mode.key
                          ? "bg-orange-500 text-white shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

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

            {sortMode === "onsite_first" && (
              <p className="px-1 text-xs font-medium text-slate-500">
                처리 우선순위: 조리중 → 10분 이상 대기 웹 주문(자동 승격) → 현장 주문 → 일반 웹 주문
              </p>
            )}

            {filteredOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-sm text-slate-500">
                해당 조건의 주문이 없습니다.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {filteredOrders.map((order) => {
                  const wait = formatElapsedWait(order.created_at, nowMs);
                  const isUrgentWeb =
                    sortMode === "onsite_first" &&
                    order.channel === "WEB" &&
                    order.status === "RECEIVED" &&
                    wait.minutes >= 10;
                  const isOnsitePriority =
                    sortMode === "onsite_first" &&
                    order.channel === "ONSITE" &&
                    order.status === "RECEIVED";
                  return (
                    <div
                      key={order.id}
                      className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm ${
                        isUrgentWeb
                          ? "border-rose-400 ring-2 ring-rose-100"
                          : isOnsitePriority
                          ? "border-orange-300 ring-1 ring-orange-100"
                          : "border-slate-200"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-2xl font-black text-slate-900">
                              #{order.order_number}
                            </span>
                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                              {order.customer_nickname}님
                            </span>
                            <StatusBadge status={order.status} />
                            <ChannelBadge channel={order.channel} />
                            {isUrgentWeb && (
                              <span className="inline-flex items-center rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                                지연 우선 (긴급)
                              </span>
                            )}
                            {isOnsitePriority && (
                              <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-100 px-2 py-0.5 text-[11px] font-bold text-orange-800">
                                현장 우선
                              </span>
                            )}
                            <PaymentBadge method={order.payment_method} />
                          </div>
                        <div className="flex flex-col items-end gap-1 text-right">
                          <span className="text-xs font-medium text-slate-400">
                            {formatKstTime(order.created_at)}
                          </span>
                          {(order.status === "RECEIVED" || order.status === "COOKING") &&
                            (() => {
                              const badgeClass =
                                wait.minutes >= 10
                                  ? "bg-rose-100 text-rose-700"
                                  : wait.minutes >= 5
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-slate-100 text-slate-600";
                              return (
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${badgeClass}`}
                                >
                                  {wait.label}
                                </span>
                              );
                            })()}
                        </div>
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
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeTab === "pos" && (
          <section className="grid gap-5 lg:grid-cols-3">
            <div className="space-y-3 lg:col-span-2">
              {truckSettings &&
                (truckSettings.is_web_order_paused ||
                  (truckSettings.max_active_orders > 0 &&
                    statusCounts.RECEIVED + statusCounts.COOKING >=
                      truckSettings.max_active_orders)) && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-800">
                    ※ 현재 웹 주문이 제한되어 있으나 현장 POS 주문은 정상 접수할 수 있습니다.
                  </div>
                )}

              {posSuccessOrder && (
                <div className="flex items-center justify-between rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
                  <div>
                    <p className="text-sm font-extrabold text-emerald-900">
                      현장 주문 #{posSuccessOrder.order_number}번 ({posSuccessOrder.customer_nickname}님) 접수 완료!
                    </p>
                    <p className="text-xs text-emerald-700">
                      손님에게 주문번호 #{posSuccessOrder.order_number}번과 닉네임({posSuccessOrder.customer_nickname})을 안내해 주세요.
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
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700" htmlFor="pos-nickname">
                      손님 닉네임 (필수 · 조회 확인용)
                    </label>
                    <button
                      type="button"
                      onClick={() => setPosNickname("현장손님")}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200"
                    >
                      기본값(현장손님)
                    </button>
                  </div>
                  <input
                    id="pos-nickname"
                    type="text"
                    maxLength={40}
                    value={posNickname}
                    onChange={(e) => setPosNickname(e.target.value)}
                    placeholder="예: 홍길동 또는 뒤 4자리"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    required
                  />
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  메뉴 관리 (추가 · 수정 · 삭제 · 품절)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  품절 전환 시 즉시 주문이 차단되며, 메뉴 삭제 시에도 기존 주문·마감 내역은 안전하게 보존됩니다.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateMenuModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-orange-600"
              >
                <Plus className="h-4 w-4" />
                새 메뉴 추가
              </button>
            </div>

            {menus.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-sm text-slate-500">
                등록된 메뉴가 없습니다. &quot;새 메뉴 추가&quot; 버튼을 눌러 메뉴를 등록해 주세요.
              </div>
            ) : (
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
                          <span className="text-[11px] font-medium text-slate-400">
                            순서 {menu.sort_order}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {formatCurrency(menu.price)}
                          {menu.description ? ` · ${menu.description}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleSoldOut(menu)}
                        className={`rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                          menu.is_sold_out
                            ? "bg-emerald-600 text-white hover:bg-emerald-700"
                            : "bg-rose-600 text-white hover:bg-rose-700"
                        }`}
                      >
                        {menu.is_sold_out ? "판매 재개" : "품절 처리"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditMenuModal(menu)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMenu(menu)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        삭제
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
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
                          <th className="px-4 py-3">닉네임</th>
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
                            <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                              {summary.business_date}에 접수된 주문이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          summary.orders.map((order) => (
                            <tr key={order.id} className="hover:bg-slate-50">
                              <td className="px-4 py-3 font-black text-slate-900">
                                #{order.order_number}
                              </td>
                              <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                                {order.customer_nickname}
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

      {menuModalOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900">
                {editingMenu ? "메뉴 수정" : "새 메뉴 추가"}
              </h3>
              <button
                type="button"
                onClick={() => setMenuModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleMenuFormSubmit} className="space-y-4">
              <div>
                <p className="mb-1.5 text-xs font-bold text-slate-700">아이콘 선택</p>
                <div className="flex flex-wrap gap-1.5">
                  {MENU_EMOJI_PRESETS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setMenuEmoji(em)}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border text-lg transition ${
                        menuEmoji === em
                          ? "border-orange-500 bg-orange-50 ring-2 ring-orange-200"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="menu-name">
                  메뉴 이름
                </label>
                <input
                  id="menu-name"
                  type="text"
                  maxLength={80}
                  value={menuName}
                  onChange={(e) => setMenuName(e.target.value)}
                  placeholder="예: 크림 치즈볼"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="menu-price">
                    가격 (원)
                  </label>
                  <input
                    id="menu-price"
                    type="number"
                    min={0}
                    max={1000000}
                    step={100}
                    value={menuPrice}
                    onChange={(e) => setMenuPrice(e.target.value)}
                    placeholder="5000"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="menu-sort">
                    정렬 순서
                  </label>
                  <input
                    id="menu-sort"
                    type="number"
                    min={0}
                    max={9999}
                    value={menuSortOrder}
                    onChange={(e) => setMenuSortOrder(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="menu-desc">
                  설명 (선택)
                </label>
                <input
                  id="menu-desc"
                  type="text"
                  maxLength={200}
                  value={menuDescription}
                  onChange={(e) => setMenuDescription(e.target.value)}
                  placeholder="예: 바삭한 튀김 속에 달콤한 크림치즈 가득"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                />
              </div>

              {menuFormError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                  {menuFormError}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMenuModalOpen(false)}
                  className="w-1/3 rounded-xl border border-slate-200 bg-white py-3 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={menuSubmitting}
                  className="w-2/3 rounded-xl bg-orange-500 py-3 text-sm font-extrabold text-white hover:bg-orange-600 disabled:opacity-60"
                >
                  {menuSubmitting ? "저장 중..." : editingMenu ? "수정 저장" : "메뉴 추가"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
