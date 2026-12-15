"use client";

/**
 * Vendors: the vendor master, maintained by the procurement team (there is
 * no vendor portal or self-registration), laid out as the design's Vendor
 * list. Needs vendor.read; adding and editing need vendor.manage, which the
 * server checks again.
 */

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiDownload, FiFileText, FiMapPin, FiMoreVertical, FiPlus, FiUserPlus } from "react-icons/fi";

import ListActionsMenu, { DropdownButton, exportRows, type ExportColumn } from "@/components/crm/ListActions";
import { ListPage, ListPageHeader, ListToolbar, PrimaryAction, StatGrid, TableCard } from "@/components/crm/ListPageShell";
import Pagination from "@/components/crm/Pagination";
import QueueTabs from "@/components/crm/QueueTabs";
import { RowMenu } from "@/components/crm/RowMenu";
import StatCard from "@/components/crm/StatCard";
import { useCloseOnOutsideClick } from "@/components/crm/useCloseOnOutsideClick";
import { hasPermission } from "@/features/auth/utils/permissions";
import { errorDetail, getVendorsApi, type Vendor, type VendorSummary } from "@/features/procurement/api/procurement.api";
import DataList, { type Column, type Sort } from "@/features/procurement/components/DataList";
import { AssignedCell } from "@/features/procurement/components/ListParts";
import { Empty, ErrorState, Loading, ProcStatus, day, humanize } from "@/features/procurement/components/shared";
import { useShowThenRefresh } from "@/lib/requestMemory";

const PAGE_SIZE = 20;

const TABS = [null, "DRAFT", "PENDING_VERIFICATION", "APPROVED", "ACTIVE", "ON_HOLD", "BLOCKED", "INACTIVE"];

const SUB = "mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400";
const ADD_ITEM = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#0b2034]";
const MENU_ITEM = "block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-[#0b2034]";

const hrefOf = (v: Vendor) => `/procurement/vendors/${v.id}`;

/* The sheet reader is large and only wanted once Add From Excel is chosen. */
const VendorImport = dynamic(() => import("@/features/procurement/components/VendorImportModal"), { ssr: false });

/** What Export Data writes: the list's own columns, with the contact in full. */
const EXPORT_COLUMNS: ExportColumn<Vendor>[] = [
  { header: "Vendor ID", value: (v) => v.vendor_code },
  { header: "Vendor Name", value: (v) => v.name },
  { header: "Vendor Type", value: (v) => (v.vendor_type === "Other" ? v.vendor_type_other || "Others" : v.vendor_type) },
  { header: "City", value: (v) => v.city },
  { header: "Contact Person", value: (v) => v.contact_person },
  { header: "Contact Email", value: (v) => v.email },
  { header: "Contact Mobile", value: (v) => v.mobile },
  { header: "Added By", value: (v) => v.created_by_name },
  { header: "Created On", value: (v) => day(v.created_at) },
  { header: "GSTIN", value: (v) => v.gstin },
  { header: "Documents", value: (v) => (v.documents_verified ? "Verified" : "Not verified") },
  { header: "Status", value: (v) => humanize(v.status) },
];

export default function VendorsPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Vendor[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [summary, setSummary] = useState<VendorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const addHolder = useCloseOnOutsideClick(adding, () => setAdding(false));
  const [menu, setMenu] = useState<number | null>(null);
  const anchors = useRef<Record<number, HTMLButtonElement | null>>({});
  const latest = useRef(0);
  const canManage = hasPermission("vendor.manage");
  /* Add From Excel and Export Data each have their own tick on Roles & Access. */
  const canImport = hasPermission("vendor.bulk_upload");
  const canExport = hasPermission("vendor.export");

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const showThenRefresh = useShowThenRefresh();
  /* What the list is narrowed and ordered by, for the page on screen and for Export Data. */
  const filters = useMemo(
    () => ({ status: status ?? undefined, search: query || undefined, sort: sort?.key, direction: sort?.direction }),
    [status, query, sort],
  );

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const params = { ...filters, page, size: PAGE_SIZE };
      await showThenRefresh(["vendors", params], () => getVendorsApi(params), (answer) => {
        setRows(answer.data);
        setSelected(new Set());
        setTotal(answer.total);
        setCounts(answer.counts || {});
        setSummary(answer.summary);
        setLoading(false);
      });
    } catch (failure) {
      if (request === latest.current) setError(errorDetail(failure, "Could not load vendors."));
      throw failure;
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [filters, page, showThenRefresh]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const all = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const count = (key: string) => (summary ? counts[key] || 0 : "—");
  const chosen = rows.filter((v) => selected.has(v.id));

  /* A header pressed once sorts ascending, again descending, a third time
     puts the list back by name. */
  const sortBy = (key: string) => {
    setSort((current) =>
      current?.key !== key ? { key, direction: "asc" } : current.direction === "asc" ? { key, direction: "desc" } : null,
    );
    setPage(1);
  };

  const columns: Column<Vendor>[] = [
    {
      header: "Vendor ID",
      sortKey: "code",
      nowrap: true,
      cell: (v) => (
        <Link href={hrefOf(v)} className="font-semibold text-[#233353] hover:underline dark:text-sky-300">
          #{v.vendor_code}
        </Link>
      ),
    },
    {
      header: "Vendor Name",
      sortKey: "name",
      primary: true,
      cell: (v) => (
        <>
          <span className="font-medium">{v.name}</span>
          {v.city && (
            <span className={`${SUB} !flex items-center gap-1`}>
              <FiMapPin size={10} aria-hidden /> {v.city}
            </span>
          )}
          <span className={SUB}>{(v.vendor_type === "Other" ? v.vendor_type_other || "Others" : v.vendor_type) || "Type not set"}</span>
        </>
      ),
    },
    {
      header: "Contact Person",
      sortKey: "contact",
      cell: (v) => (
        <>
          <span className="font-medium">{v.contact_person || "—"}</span>
          {v.email && <span className={`${SUB} [overflow-wrap:anywhere]`}>{v.email}</span>}
          {v.mobile && <span className={SUB}>{v.mobile}</span>}
        </>
      ),
    },
    { header: "Added by", cell: (v) => <AssignedCell row={{ assigned_name: v.created_by_name }} /> },
    { header: "Created On", sortKey: "created", nowrap: true, cell: (v) => day(v.created_at) },
    { header: "GSTIN", cell: (v) => <span className="break-all font-mono text-[12px]">{v.gstin || "—"}</span> },
    {
      header: "Documents",
      cell: (v) =>
        v.documents_verified ? (
          <span className="text-[12px] font-semibold text-emerald-600">Verified</span>
        ) : (
          <span className="text-[12px] text-[#999999]">Not verified</span>
        ),
    },
    { header: "Status", sortKey: "status", primary: true, cell: (v) => <ProcStatus status={v.status} /> },
    {
      header: "Actions",
      align: "right",
      cell: (v) => (
        <span data-row-menu>
          <button
            type="button"
            ref={(el) => {
              anchors.current[v.id] = el;
            }}
            aria-label={`Actions for ${v.name}`}
            aria-expanded={menu === v.id}
            onClick={() => setMenu((open) => (open === v.id ? null : v.id))}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#0b2034]"
          >
            <FiMoreVertical size={14} />
          </button>
          <RowMenu open={menu === v.id} onClose={() => setMenu(null)} anchor={() => anchors.current[v.id] ?? null} width={150}>
            <Link href={hrefOf(v)} className={MENU_ITEM}>
              View
            </Link>
            {canManage && (
              <Link href={`${hrefOf(v)}?edit=1`} className={MENU_ITEM}>
                Edit
              </Link>
            )}
          </RowMenu>
        </span>
      ),
    },
  ];

  return (
    <ListPage>
      <ListPageHeader
        title="Vendor"
        refreshing={loading}
        onRefresh={load}
        actions={
          /* The whole list as Excel needs its own tick on Roles & Access; ticked rows
             on screen can be taken as a file by the same people. */
          <ListActionsMenu
            name="Vendor"
            columns={EXPORT_COLUMNS}
            rows={rows}
            server={{ path: "/api/v1/exports/vendors", permission: "vendor.export" }}
            extra={
              canExport
                ? (close) =>
                    chosen.length > 0 ? (
                      <DropdownButton
                        icon={<FiDownload size={14} />}
                        onClick={() => {
                          exportRows("Vendor selected", EXPORT_COLUMNS, chosen);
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
        <StatCard label="Total vendors" value={summary ? summary.total : "—"} caption="on record" />
        <StatCard label="New" value={count("DRAFT")} caption="drafts, not yet sent" />
        <StatCard label="Pending Verification" value={count("PENDING_VERIFICATION")} caption="waiting to be checked" />
        <StatCard label="Verified Vendors" value={summary ? summary.verified : "—"} caption="documents verified" />
      </StatGrid>
      <div className="relative" ref={addHolder}>
        <ListToolbar
          search={search}
          onSearchChange={setSearch}
          placeholder="Search Vendor"
          trailing={
            canManage ? (
              <PrimaryAction
                icon={<FiPlus size={14} />}
                /* With Add From Excel not ticked there is one way to add, so no menu. */
                onClick={() => (canImport ? setAdding((open) => !open) : router.push("/procurement/vendors/new"))}
              >
                Add New Vendor
              </PrimaryAction>
            ) : undefined
          }
        />
        {adding && canImport && (
          <div role="menu" className="absolute right-0 top-[48px] z-50 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-[#17304a] dark:bg-[#071929]">
            <button type="button" role="menuitem" className={ADD_ITEM} onClick={() => router.push("/procurement/vendors/new")}>
              <FiUserPlus size={14} /> Add Single Vendor
            </button>
            <button
              type="button"
              role="menuitem"
              className={ADD_ITEM}
              onClick={() => {
                setAdding(false);
                setImporting(true);
              }}
            >
              <FiFileText size={14} /> Add From Excel
            </button>
          </div>
        )}
      </div>

      <TableCard>
        <QueueTabs
          tabs={TABS.map((value) => ({ value, label: value ? humanize(value) : "All", count: value ? counts[value] || 0 : all }))}
          active={status}
          onChange={(value) => { setStatus(value); setPage(1); }}
          fit
        />

        {loading && !rows.length && !error ? (
          <Loading text="Loading vendors..." />
        ) : error ? (
          <ErrorState text={error} onRetry={() => load().catch(() => {})} />
        ) : rows.length === 0 ? (
          <Empty text={query || status ? "No vendors match." : "No vendors yet. Add one with Add New Vendor."} />
        ) : (
          <DataList
            rows={rows}
            columns={columns}
            rowKey={(v) => v.id}
            rowHref={hrefOf}
            sort={sort}
            onSort={sortBy}
            selected={selected}
            onSelect={(v, checked) =>
              setSelected((current) => {
                const next = new Set(current);
                if (checked) next.add(v.id);
                else next.delete(v.id);
                return next;
              })
            }
            onSelectAll={(checked) => setSelected(checked ? new Set(rows.map((v) => v.id)) : new Set())}
          />
        )}

        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          totalItems={total}
          totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          onPageChange={setPage}
          noun="vendors"
        />
      </TableCard>

      {importing && canImport && <VendorImport onClose={() => setImporting(false)} onImported={() => load().catch(() => {})} />}
    </ListPage>
  );
}
