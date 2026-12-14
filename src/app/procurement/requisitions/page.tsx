"use client";

/**
 * Pre-Requisition: the requests this person raised or approves as manager
 * (procurement also every approved one, a super admin all), by tab - and
 * "To Approve", the requisitions, purchase requisitions and orders waiting
 * on them. The decision itself is made on the record's own page; the server
 * decides what each person may see and do.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiDownload, FiMoreVertical, FiPlus } from "react-icons/fi";

import { ListPage, ListPageHeader, PrimaryAction, StatGrid, TableCard } from "@/components/crm/ListPageShell";
import { percentChange } from "@/components/crm/kpiChange";
import ListActionsMenu, { DropdownButton, exportRows, type ExportColumn } from "@/components/crm/ListActions";
import Pagination from "@/components/crm/Pagination";
import QueueTabs from "@/components/crm/QueueTabs";
import { RowMenu } from "@/components/crm/RowMenu";
import StatCard from "@/components/crm/StatCard";
import Modal from "@/components/ui/Modal";
import { hasPermission } from "@/features/auth/utils/permissions";
import {
  cancelRequisitionApi,
  errorDetail,
  getApprovalQueueApi,
  getMyRequisitionsApi,
  getRequisitionMetaApi,
  type PurchaseOrder,
  type Requisition,
  type RequisitionMeta,
} from "@/features/procurement/api/procurement.api";
import DataList, { type Column, type Sort } from "@/features/procurement/components/DataList";
import { AssignedCell, FilterToolbar, NO_FILTERS, RequestorCell } from "@/features/procurement/components/ListParts";
import { Empty, ErrorState, Loading, Panel, RemarksPrompt, StagePill, day, money } from "@/features/procurement/components/shared";
import { useShowThenRefresh } from "@/lib/requestMemory";
import { useUIStore } from "@/lib/store/ui.store";

const PAGE_SIZE = 20;

/** The tab of things waiting on the signed-in person's approval. */
const WAITING = "WAITING_ON_ME";

const TABS = [
  { value: null, label: "All Requisitions", count: "ALL" },
  { value: "NEW", label: "New", count: "NEW" },
  { value: "DRAFT", label: "Draft", count: "DRAFT" },
  { value: "PENDING", label: "Pending", count: "PENDING" },
  { value: "COMPLETED", label: "Completed", count: "COMPLETED" },
  { value: "REJECTED", label: "Rejected", count: "REJECTED" },
] as const;

/** What Export Data writes for the ticked rows (the whole list comes from the server). */
const EXPORT_COLUMNS: ExportColumn<Requisition>[] = [
  { header: "RE Number", value: (row) => row.pr_number },
  { header: "PR Number", value: (row) => row.purchase_number },
  { header: "Requestor", value: (row) => row.requester_name },
  { header: "Requestor Email", value: (row) => row.requester_email },
  { header: "Purpose", value: (row) => row.purchase_type_label },
  { header: "Cost Center", value: (row) => row.company_name },
  { header: "Assigned To", value: (row) => row.waiting_on?.approver_label || row.assigned_name },
  { header: "Requested Date", value: (row) => day(row.pr_date) },
  { header: "Status", value: (row) => row.stage.toLowerCase() },
];

const SUB = "mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400";
const NUMBER = "font-semibold text-[#233353] hover:underline dark:text-sky-300";

/** The company a request is for, short enough for a chip: its first word. */
const costCentre = (row: Requisition) => row.company_name?.split(/[\s-]+/)[0] || row.cost_center_code || "—";

const Chip = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-block max-w-[160px] truncate rounded-md bg-slate-100 px-2 py-1 align-middle text-[11px] font-medium text-slate-700 dark:bg-[#0b2034] dark:text-slate-200">
    {children}
  </span>
);

/** PRs and requests waiting on this person, newest first. */
const waitingColumns = (kind: "request" | "purchase"): Column<Requisition>[] => [
  {
    header: kind === "purchase" ? "Purchase Requisition" : "Pre-Requisition",
    primary: true,
    cell: (row) => (
      <>
        <Link href={`/procurement/requisitions/${row.id}${kind === "purchase" ? "/purchase" : ""}`} className={NUMBER}>
          {kind === "purchase" ? row.purchase_number : row.pr_number}
        </Link>
        <span className={SUB}>{kind === "purchase" ? row.pr_number : row.purchase_type_label}</span>
      </>
    ),
  },
  {
    header: "Requestor",
    cell: (row) => (
      <>
        {row.requester_name}
        <span className={SUB}>{row.department_name || "No department"}</span>
      </>
    ),
  },
  { header: "Required By", nowrap: true, cell: (row) => day(row.required_by) },
  kind === "purchase"
    ? { header: "Estimate", align: "right", nowrap: true, primary: true, cell: (row) => money(row.estimated_total) }
    : { header: "Waiting", nowrap: true, primary: true, cell: (row) => `${row.pending_days} day${row.pending_days === 1 ? "" : "s"}` },
];

/** POs waiting on this person: the amount approval. */
const WAITING_POS: Column<PurchaseOrder>[] = [
  {
    header: "Purchase Order",
    primary: true,
    cell: (po) => (
      <>
        <Link href={`/procurement/purchase-orders/${po.id}`} className={NUMBER}>
          {po.po_number}
        </Link>
        <span className={SUB}>
          {po.pr_number}
          {po.requester_name ? `, for ${po.requester_name}` : ""}
        </span>
      </>
    ),
  },
  { header: "Vendor", cell: (po) => po.vendor_name },
  { header: "Your Step", cell: (po) => po.waiting_on?.step_label || "—" },
  { header: "Amount", align: "right", nowrap: true, primary: true, cell: (po) => money(po.grand_total, po.currency) },
];

type Waiting = { pending: Requisition[]; purchases: Requisition[]; purchase_orders: PurchaseOrder[] };

export default function PreRequisitionsPage() {
  const router = useRouter();
  const { addToast } = useUIStore();
  /* Asked of the server, which knows the rule (the Pre-Requisitions tick,
     or no role at all). Until it answers, the token's permissions decide. */
  const [canRaise, setCanRaise] = useState(() => hasPermission("requisition.create"));
  const [meta, setMeta] = useState<RequisitionMeta | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  useEffect(() => {
    getRequisitionMetaApi()
      .then((answer) => {
        setMeta(answer);
        setCanRaise(answer.me.can_raise !== false);
      })
      .catch(() => {
        /* The API client has shown why; keep the token's answer. */
      });
  }, []);

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [list, setList] = useState<Awaited<ReturnType<typeof getMyRequisitionsApi>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const [sort, setSort] = useState<Sort | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const anchors = useRef<Record<number, HTMLButtonElement | null>>({});
  const [cancelling, setCancelling] = useState<Requisition | null>(null);
  const [busy, setBusy] = useState(false);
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
      const params = {
        stage: tab && tab !== WAITING ? tab : undefined,
        search: query || undefined,
        priority: filters.priority || undefined,
        purchase_type: filters.purchase_type || undefined,
        sort: sort?.key,
        direction: sort?.direction,
        page,
        size: PAGE_SIZE,
      };
      await showThenRefresh(
        ["pre-requisitions", params],
        () => Promise.all([getApprovalQueueApi(), getMyRequisitionsApi(params)]),
        ([queue, answer]) => {
          setWaiting({ pending: queue.pending, purchases: queue.purchases || [], purchase_orders: queue.purchase_orders || [] });
          setList(answer);
          setSelected(new Set());
          setLoading(false);
        },
      );
    } catch (failure) {
      if (request === latest.current) setError(errorDetail(failure, "Could not load the requisitions."));
      throw failure;
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [tab, query, page, filters, sort, showThenRefresh]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const cancel = async (remarks: string) => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await cancelRequisitionApi(cancelling.id, remarks);
      addToast("Requisition cancelled.", "success");
      setCancelling(null);
      load().catch(() => {});
    } catch {
      /* the server's reason is shown by the API client */
    } finally {
      setBusy(false);
    }
  };

  const waitingCount = waiting ? waiting.pending.length + waiting.purchases.length + waiting.purchase_orders.length : 0;
  const summary = list?.summary;
  const change = summary ? percentChange(summary.this_month, summary.last_month) : null;
  const rows = list?.data || [];
  const chosen = rows.filter((row) => selected.has(row.id));
  /* "New" means new in procurement's queue. To the requester and their
     manager the same request is simply approved. */
  const stageShown = (row: Requisition) => (row.stage === "NEW" && list?.scope === "mine" ? "APPROVED" : row.stage);

  /* A header pressed once sorts ascending, again descending, a third time
     puts the list back with the latest first. */
  const sortBy = (key: string) => {
    setSort((current) =>
      current?.key !== key ? { key, direction: "asc" } : current.direction === "asc" ? { key, direction: "desc" } : null,
    );
    setPage(1);
  };

  const columns: Column<Requisition>[] = [
    {
      header: "RE Number",
      sortKey: "number",
      primary: true,
      nowrap: true,
      cell: (row) => (
        <>
          <Link href={`/procurement/requisitions/${row.id}`} className={NUMBER}>
            #{row.pr_number}
          </Link>
          {row.purchase_number && <span className={SUB}>#{row.purchase_number}</span>}
        </>
      ),
    },
    { header: "Requestor", sortKey: "requestor", cell: (row) => <RequestorCell row={row} /> },
    { header: "Purpose", sortKey: "purpose", cell: (row) => row.purchase_type_label || "—" },
    { header: "Cost Center", sortKey: "cost_center", cell: (row) => <Chip>{costCentre(row)}</Chip> },
    { header: "Assigned To", sortKey: "assigned", cell: (row) => <AssignedCell row={row} /> },
    { header: "Requested Date", sortKey: "date", nowrap: true, cell: (row) => day(row.pr_date) },
    { header: "Status", sortKey: "status", primary: true, cell: (row) => <StagePill stage={stageShown(row)} /> },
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
            aria-label={`Actions for ${row.pr_number}`}
            aria-expanded={menu === row.id}
            onClick={() => setMenu((open) => (open === row.id ? null : row.id))}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#0b2034]"
          >
            <FiMoreVertical size={14} />
          </button>
          <RowMenu open={menu === row.id} onClose={() => setMenu(null)} anchor={() => anchors.current[row.id] ?? null} width={160}>
            <Link href={`/procurement/requisitions/${row.id}`} className="block rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-[#0b2034]">
              View
            </Link>
            {row.can_edit && (
              <Link href={`/procurement/requisitions/${row.id}?edit=1`} className="block rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-[#0b2034]">
                Edit
              </Link>
            )}
            {row.can_cancel && (
              <button
                type="button"
                onClick={() => {
                  setMenu(null);
                  setCancelling(row);
                }}
                className="block w-full rounded-lg px-3 py-2 text-left text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/20"
              >
                Cancel
              </button>
            )}
          </RowMenu>
        </span>
      ),
    },
  ];

  const requestTable = (kind: "request" | "purchase", items: Requisition[], dense: boolean) => (
    <DataList
      dense={dense}
      rows={items}
      columns={waitingColumns(kind)}
      rowKey={(row) => row.id}
      rowHref={(row) => `/procurement/requisitions/${row.id}${kind === "purchase" ? "/purchase" : ""}`}
    />
  );
  const orderTable = (dense: boolean) => (
    <DataList
      dense={dense}
      rows={waiting?.purchase_orders || []}
      columns={WAITING_POS}
      rowKey={(po) => po.id}
      rowHref={(po) => `/procurement/purchase-orders/${po.id}`}
    />
  );
  const queues = [
    { title: "Pre-requisitions", count: waiting?.pending.length ?? 0, table: (dense: boolean) => requestTable("request", waiting?.pending || [], dense) },
    { title: "Purchase requisitions", count: waiting?.purchases.length ?? 0, table: (dense: boolean) => requestTable("purchase", waiting?.purchases || [], dense) },
    { title: "Purchase orders", count: waiting?.purchase_orders.length ?? 0, table: orderTable },
  ].filter((queue) => queue.count > 0);

  return (
    <ListPage>
      <ListPageHeader
        title="Pre-Requisition"
        refreshing={loading}
        onRefresh={load}
        actions={
          /* The whole list as Excel needs its own tick on Roles & Access; ticked rows
             on screen can be taken as a file by the same people. */
          <ListActionsMenu
            name="Pre-Requisition"
            columns={EXPORT_COLUMNS}
            rows={rows}
            server={{ path: "/api/v1/exports/pre-requisitions", permission: "requisition.export" }}
            extra={
              hasPermission("requisition.export")
                ? (close) =>
                    chosen.length > 0 && tab !== WAITING ? (
                      <DropdownButton
                        icon={<FiDownload size={14} />}
                        onClick={() => {
                          exportRows("Pre-Requisition selected", EXPORT_COLUMNS, chosen.map((row) => ({ ...row, stage: stageShown(row) })));
                          close();
                        }}
                      >
                        Export {chosen.length} selected
                      </DropdownButton>
                    ) : null
                : undefined
            }
          />
        }
      />

      <StatGrid cols={4}>
        <StatCard
          label="Total Requisition"
          value={summary ? summary.total : "—"}
          change={change?.text}
          positive={change?.up}
        />
        <StatCard label="Inhouse" value={summary ? summary.inhouse_units : "—"} caption="units from stock" />
        <StatCard label="Pending" value={summary ? summary.pending : "—"} caption="waiting for approval" />
        <StatCard label="Completed" value={summary ? summary.completed : "—"} caption="ordered or closed" />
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
        types={meta?.pre_requisition_types || []}
        trailing={
          canRaise ? (
            <PrimaryAction icon={<FiPlus size={14} />} onClick={() => router.push("/procurement/requisitions/new")}>
              Create Pre-Requisition
            </PrimaryAction>
          ) : undefined
        }
      />

      <TableCard>
        <QueueTabs
          tabs={[
            ...TABS.map((t) => ({ value: t.value, label: t.label, count: list?.counts?.[t.count] ?? 0 })),
            ...(waitingCount || tab === WAITING ? [{ value: WAITING, label: "To Approve", count: waitingCount }] : []),
          ]}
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
          <Loading text="Loading requisitions..." />
        ) : tab === WAITING ? (
          queues.length === 0 ? (
            <Empty text="Nothing to approve right now." />
          ) : queues.length === 1 ? (
            queues[0].table(false)
          ) : (
            <div className="space-y-5 p-4">
              {queues.map((queue) => (
                <Panel key={queue.title} title={`${queue.title} to approve (${queue.count})`}>
                  {queue.table(true)}
                </Panel>
              ))}
            </div>
          )
        ) : rows.length === 0 ? (
          <Empty
            text={
              query || tab || filters.priority || filters.purchase_type
                ? "No requisitions match."
                : canRaise
                  ? "No pre-requisitions yet. Use Create Pre-Requisition to raise one."
                  : "Your role does not raise pre-requisitions. Ask a super admin if you need to."
            }
          />
        ) : (
          <DataList
            rows={rows}
            columns={columns}
            rowKey={(row) => row.id}
            rowHref={(row) => `/procurement/requisitions/${row.id}`}
            sort={sort}
            onSort={sortBy}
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

        {tab !== WAITING && (
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={list?.total ?? 0}
            totalPages={Math.max(1, Math.ceil((list?.total ?? 0) / PAGE_SIZE))}
            onPageChange={setPage}
            noun="requisitions"
          />
        )}
      </TableCard>

      <Modal isOpen={cancelling !== null} onClose={() => !busy && setCancelling(null)} title={cancelling ? `Cancel ${cancelling.pr_number}` : ""}>
        {cancelling && (
          <RemarksPrompt title={`Cancel ${cancelling.pr_number}`} required={cancelling.status !== "DRAFT"} confirmLabel="Cancel Requisition" danger busy={busy} onCancel={() => setCancelling(null)} onConfirm={cancel} />
        )}
      </Modal>
    </ListPage>
  );
}
