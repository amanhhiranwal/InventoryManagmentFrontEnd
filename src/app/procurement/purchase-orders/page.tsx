"use client";

/**
 * Purchase Order: every PO raised from an approved vendor selection, by tab.
 * Needs purchase_order.read; the server refuses the list otherwise.
 *
 * Two views: Orders (the list, under four KPI cards) and Calendar (every PO
 * instalment on its due date, to fill in and submit to accounts, under the
 * money KPIs it changes). ?view=calendar opens the calendar.
 *
 * The tabs group the statuses (Confirmed is approved, sent, acknowledged and
 * part received; Completed is received and closed); the filter panel picks a
 * single status, which is how Cancelled is reached.
 */

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { FiMoreVertical, FiPlus } from "react-icons/fi";

import { ListPage, ListPageHeader, ListToolbar, PrimaryAction, StatGrid, TableCard } from "@/components/crm/ListPageShell";
import { percentChange } from "@/components/crm/kpiChange";
import Pagination from "@/components/crm/Pagination";
import QueueTabs from "@/components/crm/QueueTabs";
import { RowMenu } from "@/components/crm/RowMenu";
import StatCard from "@/components/crm/StatCard";
import { useCloseOnOutsideClick } from "@/components/crm/useCloseOnOutsideClick";
import { hasPermission } from "@/features/auth/utils/permissions";
import {
  downloadPurchaseOrderPdfApi,
  errorDetail,
  getPurchaseOrdersApi,
  type PurchaseOrder,
  type PurchaseOrderSummary,
} from "@/features/procurement/api/procurement.api";
import DataList, { type Column } from "@/features/procurement/components/DataList";
import { AssignedCell, VendorCell } from "@/features/procurement/components/ListParts";
import PaymentCalendar from "@/features/procurement/components/PaymentCalendar";
import PurchaseOrderKpis from "@/features/procurement/components/PurchaseOrderKpis";
import { Empty, ErrorState, INPUT, LABEL, Loading, ProcStatus, day, money } from "@/features/procurement/components/shared";
import ViewSwitch from "@/features/procurement/components/ViewSwitch";
import { formatCompactRupees } from "@/lib/money";
import { useShowThenRefresh } from "@/lib/requestMemory";

const PAGE_SIZE = 20;

const TABS = [
  { value: null, label: "All Orders", count: "all" },
  { value: "draft", label: "Draft", count: "draft" },
  { value: "pending", label: "Pending", count: "pending" },
  { value: "confirmed", label: "Confirmed", count: "confirmed" },
  { value: "completed", label: "Completed", count: "completed" },
] as const;

/** Every status a PO can be in, for the filter panel. */
const STATUSES: { value: string; label: string }[] = [
  { value: "DRAFT", label: "Draft" },
  { value: "PENDING_APPROVAL", label: "Pending Approval" },
  { value: "APPROVED", label: "Approved" },
  { value: "SENT", label: "Sent" },
  { value: "ACKNOWLEDGED", label: "Acknowledged" },
  { value: "PARTIALLY_RECEIVED", label: "Part Received" },
  { value: "FULLY_RECEIVED", label: "Received" },
  { value: "CLOSED", label: "Closed" },
  { value: "CANCELLED", label: "Cancelled" },
];

const MENU_ITEM = "block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-[#0b2034]";

const hrefOf = (po: PurchaseOrder) => `/procurement/purchase-orders/${po.id}`;

type View = "orders" | "calendar";
const VIEWS: { value: View; label: string }[] = [
  { value: "orders", label: "Orders" },
  { value: "calendar", label: "Calendar" },
];

/* useSearchParams needs a Suspense boundary in the App Router. */
export default function PurchaseOrdersPage() {
  return (
    <Suspense fallback={null}>
      <PurchaseOrders />
    </Suspense>
  );
}

function PurchaseOrders() {
  const router = useRouter();
  const view: View = useSearchParams().get("view") === "calendar" ? "calendar" : "orders";
  const canRaise = hasPermission("purchase_order.manage") && hasPermission("procurement.manage");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [filtering, setFiltering] = useState(false);
  const [draftStatus, setDraftStatus] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [stages, setStages] = useState<Record<string, number>>({});
  const [summary, setSummary] = useState<PurchaseOrderSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const anchors = useRef<Record<number, HTMLButtonElement | null>>({});
  const latest = useRef(0);
  const filterHolder = useCloseOnOutsideClick(filtering, () => setFiltering(false));

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const showThenRefresh = useShowThenRefresh();

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const params = { stage: tab ?? undefined, status: status || undefined, search: query || undefined, page, size: PAGE_SIZE };
      await showThenRefresh(["purchase-orders", params], () => getPurchaseOrdersApi(params), (answer) => {
        setRows(answer.data);
        setTotal(answer.total);
        setStages(answer.stages || {});
        setSummary(answer.summary);
        setLoading(false);
      });
    } catch (failure) {
      if (request === latest.current) setError(errorDetail(failure, "Could not load purchase orders."));
      throw failure;
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [tab, status, query, page, showThenRefresh]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const columns: Column<PurchaseOrder>[] = [
    {
      header: "PO Number",
      primary: true,
      nowrap: true,
      cell: (po) => (
        <>
          <Link href={hrefOf(po)} className="font-semibold text-[#233353] hover:underline dark:text-sky-300">
            #{po.po_number}
          </Link>
          <span className="mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400">{po.pr_number ? `#${po.pr_number}` : "No requisition"}</span>
        </>
      ),
    },
    { header: "Vendor Name", cell: (po) => <VendorCell row={po} /> },
    { header: "Purpose", cell: (po) => po.purpose || "—" },
    { header: "Order Value", align: "right", nowrap: true, cell: (po) => money(po.grand_total, po.currency) },
    { header: "Assigned To", cell: (po) => <AssignedCell row={po} /> },
    { header: "PR Date", nowrap: true, cell: (po) => day(po.pr_date) },
    { header: "Status", primary: true, cell: (po) => <ProcStatus status={po.status} /> },
    {
      header: "Actions",
      align: "right",
      cell: (po) => (
        <span data-row-menu>
          <button
            type="button"
            ref={(el) => {
              anchors.current[po.id] = el;
            }}
            aria-label={`Actions for ${po.po_number}`}
            aria-expanded={menu === po.id}
            onClick={() => setMenu((open) => (open === po.id ? null : po.id))}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#0b2034]"
          >
            <FiMoreVertical size={14} />
          </button>
          <RowMenu open={menu === po.id} onClose={() => setMenu(null)} anchor={() => anchors.current[po.id] ?? null} width={170}>
            <Link href={hrefOf(po)} className={MENU_ITEM}>
              View
            </Link>
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                /* A failure is shown by the API client; nothing else to do here. */
                downloadPurchaseOrderPdfApi(po.id, po.po_number).catch(() => {});
              }}
              className={MENU_ITEM}
            >
              Download PDF
            </button>
          </RowMenu>
        </span>
      ),
    },
  ];

  const change = summary && (summary.total.this_month || summary.total.last_month)
    ? percentChange(summary.total.this_month, summary.total.last_month)
    : null;
  const narrowed = Boolean(query || tab || status);

  return (
    <ListPage>
      <ListPageHeader
        title="Purchase Order"
        refreshing={loading}
        onRefresh={load}
        actions={
          <ViewSwitch
            label="Purchase Order view"
            views={VIEWS}
            active={view}
            href={(v) => (v === "calendar" ? "/procurement/purchase-orders?view=calendar" : "/procurement/purchase-orders")}
          />
        }
      />

      {view === "calendar" ? (
        <>
          <PurchaseOrderKpis summary={summary} />
          {/* Paying an instalment changes Paid and Overdue above. */}
          <PaymentCalendar title={false} onChanged={() => load().catch(() => {})} />
        </>
      ) : (
        <>
          <StatGrid cols={4}>
            <StatCard label="Total Purchase Orders" value={summary ? summary.total.count : "—"} change={change?.text} positive={change?.up} />
            <StatCard
              label="Drafts PO"
              value={summary ? formatCompactRupees(summary.drafts.value) : "—"}
              caption={summary ? `${summary.drafts.count} draft${summary.drafts.count === 1 ? "" : "s"}` : undefined}
            />
            <StatCard label="Pending Approval" value={summary ? summary.pending_approval.count : "—"} caption="waiting on approvers" />
            <StatCard label="Approved PO" value={summary ? summary.committed.count : "—"} caption="approved onward" />
          </StatGrid>

          <div className="relative" ref={filterHolder}>
            <ListToolbar
              search={search}
              onSearchChange={setSearch}
              placeholder="Search Order"
              activeFilterCount={status ? 1 : 0}
              onToggleFilters={() => {
                if (!filtering) setDraftStatus(status);
                setFiltering((was) => !was);
              }}
              trailing={
                canRaise ? (
                  <PrimaryAction icon={<FiPlus size={14} />} onClick={() => router.push("/procurement/purchase-orders/new")}>
                    Create PO
                  </PrimaryAction>
                ) : undefined
              }
            />
            {filtering && (
              <div
                role="dialog"
                aria-label="Filters"
                className="absolute right-0 top-[48px] z-50 w-[320px] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-[#17304a] dark:bg-[#071929]"
              >
                <label className="block">
                  <span className={LABEL}>Status</span>
                  <select className={INPUT} value={draftStatus} onChange={(e) => setDraftStatus(e.target.value)}>
                    <option value="">All</option>
                    {STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </label>
                <div className="mt-5 flex items-center justify-end gap-4 border-t border-slate-100 pt-4 dark:border-[#17304a]">
                  <button
                    type="button"
                    onClick={() => {
                      setStatus("");
                      setDraftStatus("");
                      setFiltering(false);
                      setPage(1);
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400"
                  >
                    Clear All Filter
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStatus(draftStatus);
                      setFiltering(false);
                      setPage(1);
                    }}
                    className="h-9 rounded-lg bg-[#24395f] px-4 text-[11px] font-semibold text-white"
                  >
                    Apply Filter
                  </button>
                </div>
              </div>
            )}
          </div>

          <TableCard>
            <QueueTabs
              tabs={TABS.map((t) => ({ value: t.value, label: t.label, count: stages[t.count] ?? 0 }))}
              active={tab}
              onChange={(value) => {
                setTab(value);
                setPage(1);
              }}
              fit
            />

            {loading && !rows.length && !error ? (
              <Loading text="Loading purchase orders..." />
            ) : error ? (
              <ErrorState text={error} onRetry={() => load().catch(() => {})} />
            ) : rows.length === 0 ? (
              <Empty text={narrowed ? "No purchase orders match." : "No purchase orders yet. Use Create PO to raise one."} />
            ) : (
              <DataList rows={rows} columns={columns} rowKey={(po) => po.id} rowHref={hrefOf} />
            )}

            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              totalItems={total}
              totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
              onPageChange={setPage}
              noun="purchase orders"
            />
          </TableCard>
        </>
      )}
    </ListPage>
  );
}
