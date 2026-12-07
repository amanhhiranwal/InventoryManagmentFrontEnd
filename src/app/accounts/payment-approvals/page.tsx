"use client";

/**
 * Accounts › Payment Approvals: the PO instalments procurement have sent to
 * accounts, in one queue of their own, apart from the sales approvals.
 *
 *   To Approve  submitted by procurement: approve, or return with the reason
 *   To Pay      approved: mark paid once the money has gone
 *   Returned    sent back to procurement, with the reason
 *   Paid        done
 *
 * Two views of the same instalments: the Queue above, or the Calendar
 * (each instalment on its due date). ?view=calendar opens the calendar.
 *
 * Needs purchase_order.pay; the server checks the list and every action.
 */

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";

import { ListPage, ListPageHeader, TableCard } from "@/components/crm/ListPageShell";
import QueueTabs from "@/components/crm/QueueTabs";
import { hasPermission } from "@/features/auth/utils/permissions";
import { errorDetail, getPaymentCalendarApi, type CalendarPayment } from "@/features/procurement/api/procurement.api";
import DataList, { type Column } from "@/features/procurement/components/DataList";
import KpiCards from "@/features/procurement/components/KpiCards";
import PaymentCalendar from "@/features/procurement/components/PaymentCalendar";
import PaymentDecision, { howPaid, type Decision } from "@/features/procurement/components/PaymentDecision";
import ViewSwitch from "@/features/procurement/components/ViewSwitch";
import { Empty, ErrorState, Loading, PaymentStatusPill, day, money } from "@/features/procurement/components/shared";
import { useShowThenRefresh } from "@/lib/requestMemory";

type Queue = "SUBMITTED" | "APPROVED" | "RETURNED" | "PAID";
type View = "queue" | "calendar";

const VIEWS: { value: View; label: string }[] = [
  { value: "queue", label: "Queue" },
  { value: "calendar", label: "Calendar" },
];

const QUEUES: { value: Queue; label: string; empty: string }[] = [
  { value: "SUBMITTED", label: "To Approve", empty: "Nothing waiting. Instalments appear here when procurement submit them." },
  { value: "APPROVED", label: "To Pay", empty: "No approved instalments are waiting to be paid." },
  { value: "RETURNED", label: "Returned", empty: "Nothing has been returned to procurement." },
  { value: "PAID", label: "Paid", empty: "No instalments have been paid yet." },
];

const SUB = "mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400";
const BUTTON = "rounded-lg px-3 py-1.5 text-[12px] font-medium disabled:opacity-50";

/** The payment's own page, with everything about it. */
const paymentHref = (p: { purchase_order_id: number; id: number }) =>
  `/accounts/payment-approvals/${p.purchase_order_id}/${p.id}`;

/* useSearchParams needs a Suspense boundary in the App Router. */
export default function PaymentApprovalsPage() {
  return (
    <Suspense fallback={null}>
      <PaymentApprovals />
    </Suspense>
  );
}

function PaymentApprovals() {
  const params = useSearchParams();
  const view: View = params.get("view") === "calendar" ? "calendar" : "queue";
  const canAct = hasPermission("purchase_order.pay");
  const [queue, setQueue] = useState<Queue>("SUBMITTED");
  const [rows, setRows] = useState<CalendarPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<{ row: CalendarPayment; action: Decision } | null>(null);

  // Every instalment of approved POs in one call, split into the queues here.
  const showThenRefresh = useShowThenRefresh();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await showThenRefresh(["payment-approvals"], () => getPaymentCalendarApi({}), (answer) => {
        setRows(answer.weeks.flatMap((w) => w.rows));
        setLoading(false);
      });
    } catch (failure) {
      setError(errorDetail(failure, "Could not load the instalments."));
      throw failure;
    } finally {
      setLoading(false);
    }
  }, [showThenRefresh]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const inQueue = rows.filter((r) => r.status === queue);
  const counts = Object.fromEntries(QUEUES.map((q) => [q.value, rows.filter((r) => r.status === q.value).length]));
  const toApprove = rows.filter((r) => r.status === "SUBMITTED").reduce((sum, r) => sum + r.amount, 0);
  const toPay = rows.filter((r) => r.status === "APPROVED").reduce((sum, r) => sum + r.amount, 0);
  const overdue = rows.filter((r) => r.overdue && r.status !== "PAID");

  const start = (row: CalendarPayment, action: Decision) => setActing({ row, action });

  const columns: Column<CalendarPayment>[] = [
    {
      header: "Purchase Order",
      primary: true,
      cell: (p) => (
        <>
          <Link href={paymentHref(p)} className="font-semibold text-[#233353] hover:underline dark:text-sky-300">
            {p.po_number}
          </Link>
          <span className={SUB}>{p.vendor_name}</span>
        </>
      ),
    },
    { header: "Instalment", cell: (p) => <>{p.label}<span className={SUB}>{p.percent}% of the PO</span></> },
    {
      header: "Due",
      nowrap: true,
      cell: (p) => (
        <>
          {day(p.due_date)}
          {p.overdue && p.status !== "PAID" && <span className="mt-0.5 block text-[11px] font-medium text-rose-600">Overdue</span>}
        </>
      ),
    },
    { header: "Paid By", cell: (p) => howPaid(p) },
    {
      header: queue === "RETURNED" ? "Returned" : queue === "PAID" ? "Paid" : "Submitted By",
      cell: (p) =>
        queue === "RETURNED" ? (
          <>
            {p.returned_by_name || "—"}
            {p.returned_reason && <span className={SUB}>{p.returned_reason}</span>}
          </>
        ) : queue === "PAID" ? (
          p.paid_by_name || "—"
        ) : (
          <>
            {p.submitted_by_name || "—"}
            {p.approved_by_name && queue === "APPROVED" && <span className={SUB}>Approved by {p.approved_by_name}</span>}
          </>
        ),
    },
    { header: "Amount", align: "right", nowrap: true, primary: true, cell: (p) => <span className="font-medium">{money(p.amount)}</span> },
    {
      header: "Status",
      cell: (p) =>
        canAct && p.status === "SUBMITTED" ? (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => start(p, "APPROVE")} className={`${BUTTON} bg-[#243454] text-white hover:bg-[#18243a]`}>
              Approve
            </button>
            <button type="button" onClick={() => start(p, "REJECT")} className={`${BUTTON} border border-rose-300 text-rose-600 hover:bg-rose-50`}>
              Return
            </button>
          </div>
        ) : canAct && p.status === "APPROVED" ? (
          <button type="button" onClick={() => start(p, "MARK_PAID")} className={`${BUTTON} bg-emerald-600 text-white hover:bg-emerald-700`}>
            Mark Paid
          </button>
        ) : (
          <PaymentStatusPill status={p.status} overdue={p.overdue} />
        ),
    },
  ];

  const current = QUEUES.find((q) => q.value === queue) ?? QUEUES[0];

  return (
    <ListPage>
      <ListPageHeader
        title="Payment Approvals"
        refreshing={loading}
        onRefresh={load}
        actions={
          <ViewSwitch
            label="Payment Approvals view"
            views={VIEWS}
            active={view}
            href={(v) => (v === "calendar" ? "/accounts/payment-approvals?view=calendar" : "/accounts/payment-approvals")}
          />
        }
      />

      <KpiCards
        label="Payment KPIs"
        cards={[
          { label: "To Approve", value: counts.SUBMITTED ?? 0, caption: money(toApprove) },
          { label: "To Pay", value: counts.APPROVED ?? 0, caption: money(toPay) },
          { label: "Overdue", value: overdue.length, caption: money(overdue.reduce((sum, r) => sum + r.amount, 0)), warn: overdue.length > 0 },
          { label: "Returned", value: counts.RETURNED ?? 0, caption: "with procurement to fix" },
        ]}
      />

      {view === "calendar" ? (
        <PaymentCalendar title={false} onChanged={() => load().catch(() => {})} />
      ) : (
      <TableCard>
        <QueueTabs
          tabs={QUEUES.map((q) => ({ value: q.value, label: q.label, count: counts[q.value] ?? 0 }))}
          active={queue}
          onChange={(value) => value && setQueue(value as Queue)}
          fit
        />
        {loading && !rows.length && !error ? (
          <Loading text="Loading the instalments..." />
        ) : error ? (
          <ErrorState text={error} onRetry={() => load().catch(() => {})} />
        ) : inQueue.length === 0 ? (
          <Empty text={current.empty} />
        ) : (
          <DataList rows={inQueue} columns={columns} rowKey={(p) => p.id} rowHref={paymentHref} />
        )}
      </TableCard>
      )}

      <PaymentDecision
        target={acting?.row ?? null}
        action={acting?.action ?? null}
        onClose={() => setActing(null)}
        onDone={() => load().catch(() => {})}
      />
    </ListPage>
  );
}
