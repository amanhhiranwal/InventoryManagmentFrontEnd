"use client";

/**
 * Purchase Orders: every PO raised from an approved vendor selection, by
 * status. Needs purchase_order.read; the server refuses the list otherwise.
 *
 * Two views under one KPI row: Orders (the list) and Calendar (every PO
 * instalment on its due date, to fill in and submit to accounts).
 * ?view=calendar opens the calendar.
 */

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { FiPlus } from "react-icons/fi";

import { ListPage, ListPageHeader, ListToolbar, PrimaryAction, TableCard } from "@/components/crm/ListPageShell";
import Pagination from "@/components/crm/Pagination";
import QueueTabs from "@/components/crm/QueueTabs";
import { hasPermission } from "@/features/auth/utils/permissions";
import { errorDetail, getPurchaseOrdersApi, type PurchaseOrder, type PurchaseOrderSummary } from "@/features/procurement/api/procurement.api";
import PaymentCalendar from "@/features/procurement/components/PaymentCalendar";
import PurchaseOrderKpis from "@/features/procurement/components/PurchaseOrderKpis";
import ViewSwitch from "@/features/procurement/components/ViewSwitch";
import DataList, { type Column } from "@/features/procurement/components/DataList";
import { Empty, ErrorState, Loading, ProcStatus, day, money } from "@/features/procurement/components/shared";
import { useShowThenRefresh } from "@/lib/requestMemory";

const PAGE_SIZE = 20;

const TABS: { value: string | null; label: string }[] = [
  { value: null, label: "All" },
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

const SUB = "mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400";

const COLUMNS: Column<PurchaseOrder>[] = [
  {
    header: "Purchase Order",
    primary: true,
    cell: (po) => (
      <>
        <Link href={`/procurement/purchase-orders/${po.id}`} className="font-semibold text-[#233353] hover:underline dark:text-sky-300">
          {po.po_number}
        </Link>
        <span className={SUB}>{day(po.po_date)}</span>
      </>
    ),
  },
  {
    header: "Vendor",
    cell: (po) => (
      <>
        {po.vendor_name}
        <span className={SUB}>{po.pr_number || "No requisition"}</span>
      </>
    ),
  },
  { header: "Sales Order", cell: (po) => po.sales_order_number || <span className="text-[#999999]">None</span> },
  { header: "Expected Delivery", nowrap: true, cell: (po) => day(po.expected_delivery) },
  { header: "Grand Total", align: "right", nowrap: true, cell: (po) => money(po.grand_total, po.currency) },
  { header: "Status", primary: true, cell: (po) => <ProcStatus status={po.status} /> },
];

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
  const [status, setStatus] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [summary, setSummary] = useState<PurchaseOrderSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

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
      const params = { status: status ?? undefined, search: query || undefined, page, size: PAGE_SIZE };
      await showThenRefresh(["purchase-orders", params], () => getPurchaseOrdersApi(params), (answer) => {
        setRows(answer.data);
        setTotal(answer.total);
        setCounts(answer.counts || {});
        setSummary(answer.summary);
        setLoading(false);
      });
    } catch (failure) {
      if (request === latest.current) setError(errorDetail(failure, "Could not load purchase orders."));
      throw failure;
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [status, query, page, showThenRefresh]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const all = Object.values(counts).reduce((sum, n) => sum + n, 0);

  return (
    <ListPage>
      <ListPageHeader
        title="Purchase Orders"
        refreshing={loading}
        onRefresh={load}
        actions={
          <ViewSwitch
            label="Purchase Orders view"
            views={VIEWS}
            active={view}
            href={(v) => (v === "calendar" ? "/procurement/purchase-orders?view=calendar" : "/procurement/purchase-orders")}
          />
        }
      />
      <PurchaseOrderKpis summary={summary} />

      {view === "calendar" ? (
        /* Paying an instalment changes Paid and Overdue above. */
        <PaymentCalendar title={false} onChanged={() => load().catch(() => {})} />
      ) : (
      <>
      {/* New Purchase Order opens the form; POs from compared quotations
          are still raised on the Procurement Desk. */}
      <ListToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by PO number or vendor"
        trailing={
          canRaise ? (
            <PrimaryAction icon={<FiPlus size={14} />} onClick={() => router.push("/procurement/purchase-orders/new")}>
              New Purchase Order
            </PrimaryAction>
          ) : undefined
        }
      />

      <TableCard>
        <QueueTabs
          tabs={TABS.map((t) => ({ ...t, count: t.value ? counts[t.value] || 0 : all }))}
          active={status}
          onChange={(value) => { setStatus(value); setPage(1); }}
          fit
        />

        {loading && !rows.length && !error ? (
          <Loading text="Loading purchase orders..." />
        ) : error ? (
          <ErrorState text={error} onRetry={() => load().catch(() => {})} />
        ) : rows.length === 0 ? (
          <Empty text={query || status ? "No purchase orders match." : "No purchase orders yet. Use New Purchase Order to raise one."} />
        ) : (
          <DataList rows={rows} columns={COLUMNS} rowKey={(po) => po.id} rowHref={(po) => `/procurement/purchase-orders/${po.id}`} />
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
