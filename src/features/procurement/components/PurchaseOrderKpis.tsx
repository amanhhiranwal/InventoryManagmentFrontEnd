/* The Purchase Orders KPI row, in the same card style as the Procurement
 * Desk's: six across on a laptop, three on a tablet, two on a phone. The
 * figures come from the server with the list, over every PO. */

import type { PurchaseOrderSummary } from "../api/procurement.api";
import KpiCards, { compactMoney as compact } from "./KpiCards";

const pos = (n: number) => `${n} PO${n === 1 ? "" : "s"}`;

export default function PurchaseOrderKpis({ summary }: { summary: PurchaseOrderSummary | null }) {
  const s = summary;
  return (
    <KpiCards
      label="Purchase order KPIs"
      cards={[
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
      ]}
    />
  );
}
