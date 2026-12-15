import { CheckCircle2, ChefHat, Clock, XCircle } from "lucide-react";
import type { OrderStatus } from "../types";

const STEPS: { key: OrderStatus; label: string; desc: string }[] = [
  { key: "RECEIVED", label: "주문 접수", desc: "주문이 정상 접수되었습니다" },
  { key: "COOKING", label: "조리 중", desc: "맛있게 조리하고 있습니다" },
  { key: "COMPLETED", label: "조리 완료", desc: "픽업대에서 음식을 받아가세요!" },
];

export function OrderStatusStepper({ status }: { status: OrderStatus }) {
  if (status === "CANCELED") {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center">
        <XCircle className="mx-auto mb-2 h-8 w-8 text-rose-500" />
        <p className="text-base font-bold text-rose-800">주문이 취소되었습니다</p>
        <p className="mt-1 text-xs text-rose-600">자세한 사항은 트럭 운영자에게 문의해 주세요.</p>
      </div>
    );
  }

  const currentIdx = STEPS.findIndex((s) => s.key === status);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {STEPS.map((step, idx) => {
          const isReached = idx <= currentIdx;
          const isCurrent = idx === currentIdx;
          const Icon = idx === 0 ? Clock : idx === 1 ? ChefHat : CheckCircle2;

          return (
            <div
              key={step.key}
              className={`flex flex-col items-center rounded-xl border p-3 text-center transition ${
                isCurrent
                  ? "border-orange-500 bg-orange-50 shadow-sm ring-2 ring-orange-200"
                  : isReached
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-slate-50 text-slate-400"
              }`}
            >
              <Icon
                className={`mb-1.5 h-6 w-6 ${
                  isCurrent
                    ? "text-orange-600"
                    : isReached
                    ? "text-emerald-600"
                    : "text-slate-300"
                }`}
              />
              <span
                className={`text-xs font-bold ${
                  isCurrent ? "text-orange-900" : isReached ? "text-emerald-900" : "text-slate-400"
                }`}
              >
                {idx + 1}. {step.label}
              </span>
            </div>
          );
        })}
      </div>
      <div className="rounded-lg bg-slate-100 px-3 py-2 text-center text-sm font-medium text-slate-700">
        {STEPS[currentIdx]?.desc}
      </div>
    </div>
  );
}
