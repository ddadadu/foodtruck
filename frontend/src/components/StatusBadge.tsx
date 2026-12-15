import type { OrderChannel, OrderStatus, PaymentMethod } from "../types";
import {
  CHANNEL_LABELS,
  CHANNEL_STYLES,
  PAYMENT_LABELS,
  STATUS_LABELS,
  STATUS_STYLES,
} from "../utils/format";

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

export function ChannelBadge({ channel }: { channel: OrderChannel }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${CHANNEL_STYLES[channel]}`}
    >
      {CHANNEL_LABELS[channel]}
    </span>
  );
}

export function PaymentBadge({ method }: { method: PaymentMethod }) {
  return (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
      {PAYMENT_LABELS[method]}
    </span>
  );
}
