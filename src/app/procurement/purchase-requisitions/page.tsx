"use client";

/**
 * Purchase Requisition: every PR, raised against a pre-requisition or on its
 * own, by tab. It takes the place of the procurement desk's list. A head or
 * manager without procurement.read sees the ones put to them for approval.
 * Adding and cancelling need procurement.manage - the server checks all of it.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiDownload, FiMoreVertical, FiPlus } from "react-icons/fi";

import ListActionsMenu, { DropdownButton, exportRows, type ExportColumn } from "@/components/crm/ListActions";
import { ListPage, ListPageHeader, PrimaryAction, StatGrid, TableCard } from "@/components/crm/ListPageShell";
import { percentChange } from "@/components/crm/kpiChange";
import Pagination from "@/components/crm/Pagination";
import QueueTabs from "@/components/crm/QueueTabs";
import { RowMenu } from "@/components/crm/RowMenu";
import StatCard from "@/components/crm/StatCard";
import Modal from "@/components/ui/Modal";
import { hasPermission } from "@/features/auth/utils/permissions";
import {
  errorDetail,
  getPurchaseRequisitionsApi,
  getRequisitionMetaApi,
  setProcurementStatusApi,
  type Requisition,
  type RequisitionMeta,
} from "@/features/procurement/api/procurement.api";
import DataList, { type Column } from "@/features/procurement/components/DataList";
import { AssignedCell, FilterToolbar, NO_FILTERS, RequestorCell } from "@/features/procurement/components/ListParts";
import { Empty, ErrorState, Loading, PurchasePill, RemarksPrompt, day, money, purchaseStandingText } from "@/features/procurement/components/shared";
import { formatCompactRupees } from "@/lib/money";
import { useShowThenRefresh } from "@/lib/requestMemory";
import { useUIStore } from "@/lib/store/ui.store";

const PAGE_SIZE = 20;

const TABS = [
  { value: null, label: "All Orders", count: "ALL" },
  { value: "DRAFT", label: "Draft", count: "DRAFT" },
  { value: "PENDING", label: "Pending", count: "PENDING" },
  { value: "APPROVED", label: "Approved", count: "APPROVED" },
  { value: "COMPLETED", label: "Completed", count: "COMPLETED" },
] as const;

/** What Export Data writes: the list's columns, with the requestor in full. */
const EXPORT_COLUMNS: ExportColumn<Requisition>[] = [
  { header: "PR Number", value: (row) => row.purchase_number },
  { header: "Pre-Requisition", value: (row) => (row.direct ? "" : row.pr_number) },
  { header: "Requestor", value: (row) => row.requester_name },
  { header: "Requestor Email", value: (row) => row.requester_email },
  { header: "Location", value: (row) => row.requester_location },
  { header: "Purpose", value: (row) => row.purchase_type_label },
  { header: "Order Value", value: (row) => row.estimated_total },
  { header: "Assigned To", value: (row) => row.waiting_on?.approver_label || row.assigned_name },
  { header: "PR Date", value: (row) => day(row.purchase_raised_at) },
  { header: "Status", value: (row) => purchaseStandingText(row) },
];

const MENU_ITEM = "block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-[#0b2034]";

const hrefOf = (row: Requisition) => `/procurement/requisitions/${row.id}/purchase`;

export default function PurchaseRequisitionsPage() {
  const router = useRouter();
  const { addToast } = useUIStore();
  const canManage = hasPermission("procurement.manage");

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [tab, setTab] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<RequisitionMeta | null>(null);
  const [list, setList] = useState<Awaited<ReturnType<typeof getPurchaseRequisitionsApi>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const anchors = useRef<Record<number, HTMLButtonElement | null>>({});
  const [cancelling, setCancelling] = useState<Requisition | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    getRequisitionMetaApi()
      .then(setMeta)
      .catch(() => {
        /* The API client has shown why; the filter panel offers "All". */
      });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const showThenRefresh = useShowThenRefresh();

  /* What the list is narrowed by, for the page on screen and for Export Data. */
  const paramsFor = useCallback(
    (at: number, size: number) => ({
      stage: tab || undefined,
      search: query || undefined,
      priority: filters.priority || undefined,
      purchase_type: filters.purchase_type || undefined,
      page: at,
      size,
    }),
    [tab, query, filters],
  );

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const params = paramsFor(page, PAGE_SIZE);
      await showThenRefresh(
        ["purchase-requisitions", params],
        () => getPurchaseRequisitionsApi(params),
        (answer) => {
          setList(answer);
          setSelected(new Set());
          setLoading(false);
        },
      );
    } catch (failure) {
      if (request === latest.current) setError(errorDetail(failure, "Could not load the purchase requisitions."));
      throw failure;
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [paramsFor, page, showThenRefresh]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const cancel = async (remarks: string) => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await setProcurementStatusApi(cancelling.id, "CANCELLED", remarks);
      addToast("Requisition cancelled.", "success");
      setCancelling(null);
      load().catch(() => {});
    } catch {
      /* the server's reason is shown by the API client */
    } finally {
      setBusy(false);
    }
  };

  const summary = list?.summary;
  const change = summary && (summary.this_month || summary.last_month) ? percentChange(summary.this_month, summary.last_month) : null;
  const rows = list?.data || [];
  const chosen = rows.filter((row) => selected.has(row.id));

  /* Every requisition the list is narrowed to, not just this page. */
  const fetchAll = async () => {
    const everything: Requisition[] = [];
    for (let at = 1; ; at += 1) {
      const answer = await getPurchaseRequisitionsApi(paramsFor(at, 100));
      everything.push(...answer.data);
      if (!answer.data.length || everything.length >= answer.total) return everything;
    }
  };
  const narrowed = Boolean(query || tab || filters.priority || filters.purchase_type);

  const columns: Column<Requisition>[] = [
    {
      header: "PR Number",
      primary: true,
      nowrap: true,
      cell: (row) => (
        <>
          <Link href={hrefOf(row)} className="font-semibold text-[#233353] hover:underline dark:text-sky-300">
            #{row.purchase_number}
          </Link>
          {!row.direct && <span className="mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400">#{row.pr_number}</span>}
        </>
      ),
    },
    { header: "Requestor", cell: (row) => <RequestorCell row={row} /> },
    { header: "Purpose", cell: (row) => row.purchase_type_label || "—" },
    { header: "Order Value", align: "right", nowrap: true, cell: (row) => money(row.estimated_total, row.currency) },
    { header: "Assigned To", cell: (row) => <AssignedCell row={row} /> },
    { header: "PR Date", nowrap: true, cell: (row) => day(row.purchase_raised_at) },
    { header: "Status", primary: true, cell: (row) => <PurchasePill pr={row} /> },
    {
      header: "Actions",
      align: "right",
      cell: (row) => (
        <span data-row-menu>
          <button
            type="button"
            ref={(el) => {
              anchors.current[row.id] = el;
            }}
            aria-label={`Actions for ${row.purchase_number}`}
            aria-expanded={menu === row.id}
            onClick={() => setMenu((open) => (open === row.id ? null : row.id))}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#0b2034]"
          >
            <FiMoreVertical size={14} />
          </button>
          <RowMenu open={menu === row.id} onClose={() => setMenu(null)} anchor={() => anchors.current[row.id] ?? null} width={170}>
            <Link href={hrefOf(row)} className={MENU_ITEM}>
              {row.purchase_stage === "DRAFT" && row.purchase_status !== "RETURNED" && canManage ? "Edit" : "View"}
            </Link>
            {canManage && row.purchase_stage !== "COMPLETED" && row.purchase_stage !== "CANCELLED" && (
              <button
                type="button"
                onClick={() => {
                  setMenu(null);
                  setCancelling(row);
                }}
                className={`${MENU_ITEM} text-rose-600`}
              >
                Cancel Requisition
              </button>
            )}
          </RowMenu>
        </span>
      ),
    },
  ];

  return (
    <ListPage>
      <ListPageHeader
        title="Purchase Requisition"
        refreshing={loading}
        onRefresh={load}
        actions={
          /* Export Data takes every requisition the list is narrowed to; ticked rows can be taken alone. */
          <ListActionsMenu
            name="Purchase Requisition"
            columns={EXPORT_COLUMNS}
            rows={rows}
            fetchRows={fetchAll}
            extra={(close) =>
              chosen.length > 0 ? (
                <DropdownButton
                  icon={<FiDownload size={14} />}
                  onClick={() => {
                    exportRows("Purchase Requisition selected", EXPORT_COLUMNS, chosen);
                    close();
                  }}
                >
                  Export {chosen.length} selected
                </DropdownButton>
              ) : null
            }
          />
        }
      />

      <StatGrid cols={4}>
        <StatCard label="Total Requisition" value={summary ? summary.total : "—"} change={change?.text} positive={change?.up} />
        <StatCard label="Draft PRs" value={summary ? formatCompactRupees(summary.draft_value) : "—"} caption="estimated value" />
        <StatCard label="Pending Approval" value={summary ? summary.pending : "—"} caption="waiting on approvers" />
        <StatCard label="Approved PRs" value={summary ? summary.approved : "—"} caption="ready to order" />
      </StatGrid>

      <FilterToolbar
        search={search}
        onSearchChange={setSearch}
        value={filters}
        onApply={(next) => {
          setFilters(next);
          setPage(1);
        }}
        priorities={meta?.priorities || []}
        types={meta?.purchase_types || []}
        trailing={
          canManage ? (
            <PrimaryAction icon={<FiPlus size={14} />} onClick={() => router.push("/procurement/purchase-requisitions/new")}>
              Add Purchase Requisition
            </PrimaryAction>
          ) : undefined
        }
      />

      <TableCard>
        <QueueTabs
          tabs={TABS.map((t) => ({ value: t.value, label: t.label, count: list?.counts?.[t.count] ?? 0 }))}
          active={tab}
          onChange={(value) => {
            setTab(value);
            setPage(1);
          }}
          fit
        />

        {error ? (
          <ErrorState text={error} onRetry={() => load().catch(() => {})} />
        ) : loading && !list ? (
          <Loading text="Loading purchase requisitions..." />
        ) : rows.length === 0 ? (
          <Empty
            text={
              narrowed
                ? "No purchase requisitions match."
                : list?.scope === "approver"
                  ? "No purchase requisitions have come to you for approval yet."
                  : "No purchase requisitions yet. Raise one from an approved pre-requisition, or use Add Purchase Requisition."
            }
          />
        ) : (
          <DataList
            rows={rows}
            columns={columns}
            rowKey={(row) => row.id}
            rowHref={hrefOf}
            selected={selected}
            onSelect={(row, checked) =>
              setSelected((current) => {
                const next = new Set(current);
                if (checked) next.add(row.id);
                else next.delete(row.id);
                return next;
              })
            }
            onSelectAll={(checked) => setSelected(checked ? new Set(rows.map((row) => row.id)) : new Set())}
          />
        )}

        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          totalItems={list?.total ?? 0}
          totalPages={Math.max(1, Math.ceil((list?.total ?? 0) / PAGE_SIZE))}
          onPageChange={setPage}
          noun="purchase requisitions"
        />
      </TableCard>

      <Modal isOpen={cancelling !== null} onClose={() => !busy && setCancelling(null)} title={cancelling ? `Cancel ${cancelling.purchase_number}` : ""}>
        {cancelling && (
          <RemarksPrompt title={`Cancel ${cancelling.purchase_number}`} required confirmLabel="Cancel Requisition" danger busy={busy} onCancel={() => setCancelling(null)} onConfirm={cancel} />
        )}
      </Modal>
    </ListPage>
  );
}
