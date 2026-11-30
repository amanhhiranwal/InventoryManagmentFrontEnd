/* The Purchase Orders KPI row, in the same card style as the Procurement
 * Desk's: six across on a laptop, three on a tablet, two on a phone. The
 * figures come from the server with the list, over every PO. */

import type { PurchaseOrderSummary } from "../api/procurement.api";

/** ₹ in lakh / crore, the way the business reads large sums. */
const compact = (value: number) => {
  if (value >= 1e7) return `₹${(value / 1e7).toFixed(2)} Cr`;
  if (value >= 1e5) return `₹${(value / 1e5).toFixed(2)} L`;
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};

const pos = (n: number) => `${n} PO${n === 1 ? "" : "s"}`;

export default function PurchaseOrderKpis({ summary }: { summary: PurchaseOrderSummary | null }) {
  const s = summary;
  const cards = [
    { label: "Committed", value: s ? compact(s.committed.value) : "—", caption: s ? `${pos(s.committed.count)} approved onward` : "loading" },
    { label: "Awaiting Approval", value: s ? s.pending_approval.count : "—", caption: s ? compact(s.pending_approval.value) : "loading" },
    { label: "To Receive", value: s ? s.to_receive.count : "—", caption: s ? `${compact(s.to_receive.value)} still to come in` : "loading" },
    { label: "Received", value: s ? s.received.count : "—", caption: s ? `${compact(s.received.value)} fully received` : "loading" },
    { label: "Paid", value: s ? compact(s.paid.value) : "—", caption: s ? `${compact(s.paid.outstanding)} still to pay` : "loading" },
    {
      label: "Payments Overdue",
      value: s ? s.overdue_payments.count : "—",
      caption: s ? (s.overdue_payments.count ? `${compact(s.overdue_payments.value)} past due` : "none past due") : "loading",
      warn: !!s && s.overdue_payments.count > 0,
    },
  ];

  return (
    <dl aria-label="Purchase order KPIs" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      {cards.map((card) => (
        <div
          key={card.label}
          className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white px-3 py-3 dark:border-[#17304a] dark:bg-[#071929]"
        >
          <dt className="text-[11px] leading-tight text-slate-500 dark:text-slate-400">{card.label}</dt>
          <dd
            className={`mt-1.5 truncate text-[clamp(16px,1.6vw,22px)] font-semibold leading-tight tabular-nums ${
              card.warn ? "text-rose-600 dark:text-rose-400" : "text-[#233353] dark:text-white"
            }`}
          >
            {typeof card.value === "number" ? card.value.toLocaleString("en-IN") : card.value}
          </dd>
          <dd className="mt-1 text-[10px] leading-snug text-slate-400 dark:text-slate-500">{card.caption}</dd>
        </div>
      ))}
    </dl>
  );
}
