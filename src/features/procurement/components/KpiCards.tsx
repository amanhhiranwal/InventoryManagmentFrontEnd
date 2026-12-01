/* A row of KPI cards: a label, the figure, a caption under it. Used across
 * procurement (Purchase Orders, Vendors, Payment Approvals) so every KPI
 * row reads the same: two across on a phone, more as the page widens. */

export interface Kpi {
  label: string;
  value: string | number;
  caption: string;
  /** Shown in red: something needs attention. */
  warn?: boolean;
}

/** ₹ in lakh / crore, the way the business reads large sums. */
export const compactMoney = (value: number) => {
  if (value >= 1e7) return `₹${(value / 1e7).toFixed(2)} Cr`;
  if (value >= 1e5) return `₹${(value / 1e5).toFixed(2)} L`;
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};

const COLUMNS: Record<number, string> = {
  4: "grid-cols-2 lg:grid-cols-4",
  6: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
};

export default function KpiCards({ label, cards }: { label: string; cards: Kpi[] }) {
  return (
    <dl aria-label={label} className={`grid gap-2.5 ${COLUMNS[cards.length] || "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"}`}>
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
