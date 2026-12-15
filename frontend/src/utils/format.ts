import type { Order, OrderChannel, OrderStatus, PaymentMethod } from "../types";

export const STATUS_LABELS: Record<OrderStatus, string> = {
  RECEIVED: "접수",
  COOKING: "조리중",
  COMPLETED: "완료",
  CANCELED: "취소",
};

export const STATUS_STYLES: Record<OrderStatus, string> = {
  RECEIVED: "bg-amber-100 text-amber-800 border-amber-200",
  COOKING: "bg-blue-100 text-blue-800 border-blue-200",
  COMPLETED: "bg-emerald-100 text-emerald-800 border-emerald-200",
  CANCELED: "bg-rose-100 text-rose-800 border-rose-200",
};

export const CHANNEL_LABELS: Record<OrderChannel, string> = {
  WEB: "웹 주문",
  ONSITE: "현장 주문",
};

export const CHANNEL_STYLES: Record<OrderChannel, string> = {
  WEB: "bg-violet-100 text-violet-800 border-violet-200",
  ONSITE: "bg-slate-200 text-slate-800 border-slate-300",
};

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CARD: "카드결제",
  TRANSFER: "계좌이체",
  PAY_AT_COUNTER: "현장결제",
};

export function formatCurrency(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

export function formatKstTime(isoDateTime: string): string {
  const date = new Date(isoDateTime);
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function getKstTodayString(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function formatElapsedWait(
  isoDateTime: string,
  nowMs: number
): { label: string; minutes: number } {
  const createdMs = new Date(isoDateTime).getTime();
  if (Number.isNaN(createdMs)) {
    return { label: "방금 전", minutes: 0 };
  }
  const diffMinutes = Math.max(0, Math.floor((nowMs - createdMs) / 60000));
  if (diffMinutes < 1) {
    return { label: "방금 전", minutes: 0 };
  }
  if (diffMinutes < 60) {
    return { label: `${diffMinutes}분 경과`, minutes: diffMinutes };
  }
  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;
  return { label: `${hours}시간 ${mins}분 경과`, minutes: diffMinutes };
}

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function downloadSummaryCsv(businessDate: string, orders: Order[]): void {
  const header = ["영업일", "주문번호", "닉네임", "접수경로", "결제방식", "최종상태", "주문내역", "총금액(원)", "접수시각", "메모"];
  const rows = orders.map((order) => {
    const itemText = order.items
      .map((item) => `${item.menu_name_snapshot}x${item.quantity}`)
      .join(" / ");
    return [
      order.business_date,
      `#${order.order_number}`,
      order.customer_nickname,
      CHANNEL_LABELS[order.channel],
      PAYMENT_LABELS[order.payment_method],
      STATUS_LABELS[order.status],
      itemText,
      String(order.total_amount),
      formatKstTime(order.created_at),
      order.memo ?? "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  const csvContent = "\uFEFF" + [header.map(escapeCsvCell).join(","), ...rows].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `foodtruck-summary-${businessDate}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
