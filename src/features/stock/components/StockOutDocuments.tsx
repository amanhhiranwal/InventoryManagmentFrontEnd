"use client";

/**
 * Stock Out's Returned to Vendors and Written Off views, in Issued Units'
 * format: the figures across the top, then one row per product line of a
 * vendor return or a stock adjustment out.
 *
 * Also Issued to Departments: requisitioned goods given from stock.
 *
 *   Out                posted: the goods have left.
 *   Awaiting Approval  sent for approval, not gone yet.
 *
 * Read-only: these are drafted and approved on the Stock page. The server
 * checks stock_out.read on every request.
 */

import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { CgSpinner } from "react-icons/cg";

import { LIST_TABLE, ListPageHeader, ListToolbar, StatGrid, TableCard } from "@/components/crm/ListPageShell";
import Pagination from "@/components/crm/Pagination";
import QueueTabs from "@/components/crm/QueueTabs";
import StatCard from "@/components/crm/StatCard";
import { hasPermission } from "@/features/auth/utils/permissions";
import {
  getStockOutDocumentsApi,
  type StockOutKind,
  type StockOutLine,
  type StockOutStage,
  type StockOutSummary,
} from "@/features/stock/api/stock.api";
import { errorText, money, qty } from "@/features/stock/components/stockUi";
import { formatDateTime } from "@/lib/datetime";
import { useShowThenRefresh } from "@/lib/requestMemory";

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 300;
const TH = "px-5 py-3 text-[12px] font-normal text-[#777777] dark:text-slate-400";

/** Reason codes and stock states, as people say them. */
const SAY: Record<string, string> = {
  REJECTED: "Rejected at QC",
  BLOCKED: "Damaged",
  UNRESTRICTED: "Good stock",
  DAMAGE: "Damage",
  LOSS: "Loss",
  THEFT: "Theft",
  EXPIRY: "Expiry",
  COUNT_VARIANCE: "Count variance",
  DATA_CORRECTION: "Data correction",
  OTHER: "Other",
};
const say = (code?: string | null) => (code ? SAY[code] || code.replace(/_/g, " ").toLowerCase() : "—");

const COPY: Record<StockOutKind, { intro: string; noun: string; empty: string; search: string }> = {
  returned: {
    intro: "Goods sent back to the supplier against their GRN: rejected at quality check, damaged, or good stock returned.",
    noun: "returns",
    empty: "Nothing has been returned to a vendor yet.",
    search: "Search by return number, product or SKU",
  },
  written_off: {
    intro: "Stock taken off the books by an approved adjustment: damage, loss, theft, expiry and the like.",
    noun: "write-offs",
    empty: "Nothing has been written off yet.",
    search: "Search by adjustment number, product, SKU or reason",
  },
  to_departments: {
    intro: "Requisitioned goods given from stock to the requester's department instead of being bought, once the store approved the issue.",
    noun: "issues",
    empty: "Nothing has been issued to a department yet.",
    search: "Search by issue number, product or SKU",
  },
};

/** Per view: the first column's name and what the third card shows. */
const NAMES: Record<StockOutKind, { doc: string; units: string; top: string; tab: string; docs: [string, string] }> = {
  returned: { doc: "Return", units: "Units Returned", top: "Mostly", tab: "Returned", docs: ["return", "returns"] },
  written_off: { doc: "Adjustment", units: "Units Written Off", top: "Top Reason", tab: "Written Off", docs: ["adjustment", "adjustments"] },
  to_departments: { doc: "Issue", units: "Units Issued", top: "Most Issued", tab: "Issued", docs: ["issue", "issues"] },
};

function Cards({ kind, s }: { kind: StockOutKind; s: StockOutSummary | null }) {
  const unpriced = s && s.unpriced_lines > 0 ? `, ${s.unpriced_lines} line${s.unpriced_lines === 1 ? "" : "s"} with no cost` : "";
  return (
    <StatGrid cols={4}>
      <StatCard
        label={NAMES[kind].units}
        value={s ? qty(s.units) : "—"}
        caption={s ? `in ${s.documents} ${NAMES[kind].docs[s.documents === 1 ? 0 : 1]}` : "loading"}
      />
      <StatCard label="Value at Cost" value={s ? money(s.value) : "—"} caption={s ? `what left the books${unpriced}` : "loading"} />
      <StatCard
        label={NAMES[kind].top}
        value={s?.top_reason ? (kind === "to_departments" ? s.top_reason.code : say(s.top_reason.code)) : "—"}
        caption={s?.top_reason ? `${qty(s.top_reason.units)} unit${s.top_reason.units === 1 ? "" : "s"}` : "nothing yet"}
      />
      <StatCard
        label="Awaiting Approval"
        value={s ? s.pending_documents : "—"}
        caption={s ? `${qty(s.pending_units)} units not gone yet` : "loading"}
      />
    </StatGrid>
  );
}

export default function StockOutDocuments({ kind, switcher }: { kind: StockOutKind; switcher: ReactNode }) {
  const copy = COPY[kind];
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<StockOutStage>("out");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<StockOutLine[] | null>(null);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<StockOutSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const canOpenGrn = hasPermission("grn.read");
  const canOpenRequisition = hasPermission("procurement.read");

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const showThenRefresh = useShowThenRefresh();

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const params = { stage, search: query || undefined, page, size: PAGE_SIZE };
      await showThenRefresh(["stock-out-documents", kind, params], () => getStockOutDocumentsApi(kind, params), (answer) => {
        setRows(answer.data);
        setTotal(answer.total);
        setSummary(answer.summary);
        setLoading(false);
      });
    } catch (err: unknown) {
      if (request === latest.current) setError(errorText(err, `Could not load the ${copy.noun}.`));
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [kind, stage, query, page, copy.noun, showThenRefresh]);

  useEffect(() => {
    void load();
  }, [load]);

  const list = rows || [];

  return (
    <>
      <ListPageHeader title="Stock Out" refreshing={loading} onRefresh={load} />
      {switcher}
      <p className="-mt-3 text-[13px] text-[#777777] dark:text-slate-400">{copy.intro}</p>

      <Cards kind={kind} s={summary} />

      <ListToolbar search={search} onSearchChange={setSearch} placeholder={copy.search} />

      <TableCard>
        <QueueTabs
          tabs={[
            /* Lines, as the table lists them. */
            { value: "out", label: NAMES[kind].tab, count: summary?.lines ?? 0 },
            { value: "pending", label: "Awaiting Approval", count: summary?.pending_lines ?? 0 },
          ]}
          active={stage}
          onChange={(value) => {
            setStage((value as StockOutStage) || "out");
            setPage(1);
          }}
        />

        {loading && !rows ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-400">
            <CgSpinner className="animate-spin text-3xl text-primary" />
            <span className="text-xs">Loading the {copy.noun}...</span>
          </div>
        ) : error ? (
          <p role="alert" className="px-5 py-12 text-center text-[13px] text-rose-600 dark:text-rose-400">
            {error}
          </p>
        ) : list.length === 0 ? (
          <p className="px-5 py-12 text-center text-[13px] text-[#777777] dark:text-slate-400">
            {query ? "Nothing matches." : stage === "pending" ? "Nothing is waiting for approval." : copy.empty}
          </p>
        ) : (
          <div className="max-h-[calc(100vh-360px)] min-h-[260px] overflow-auto">
            <table className={`w-full min-w-[1200px] text-left ${LIST_TABLE}`}>
              <thead className="sticky top-0 z-20">
                <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:bg-white dark:[&>th]:bg-[#071929]">
                  <th className={TH}>{NAMES[kind].doc}</th>
                  <th className={TH}>Product</th>
                  <th className={`${TH} text-right`}>Qty</th>
                  <th className={`${TH} text-right`}>Value</th>
                  {kind === "to_departments" ? (
                    <th className={TH}>Requisition / Department</th>
                  ) : (
                    <th className={TH}>{kind === "returned" ? "What Went Back" : "Reason"}</th>
                  )}
                  {kind === "returned" && <th className={TH}>Supplier / GRN</th>}
                  <th className={TH}>Warehouse</th>
                  <th className={TH}>Raised By</th>
                  <th className={TH}>{stage === "out" ? "Approved" : "Sent"}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((row) => (
                  <tr
                    key={row.line_id}
                    className="align-top text-[13px] text-[#141414] transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#0b2034]"
                  >
                    <td className="whitespace-nowrap px-5 py-4 font-semibold">{row.doc_number}</td>
                    <td className="min-w-[220px] px-5 py-4">
                      <span className="font-semibold">{row.product_name || "—"}</span>
                      <span className="mt-1 block font-mono text-[11px] text-[#777777] dark:text-slate-400">{row.sku}</span>
                      {row.serials.length > 0 && (
                        <span className="mt-1 block text-[11px] text-[#777777] dark:text-slate-400">
                          Serials: {row.serials.join(", ")}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums">{qty(row.quantity)}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-right tabular-nums">
                      {row.value == null ? <span title="No unit cost on this line">—</span> : money(row.value)}
                    </td>
                    {kind === "to_departments" ? (
                      <td className="min-w-[200px] px-5 py-4">
                        {row.pr_number && canOpenRequisition && row.requisition_id ? (
                          <Link href={`/procurement/requisitions/${row.requisition_id}`} className="font-semibold text-[#233353] hover:underline dark:text-sky-300">
                            {row.pr_number}
                          </Link>
                        ) : (
                          <span className="font-semibold">{row.pr_number || "—"}</span>
                        )}
                        <span className="mt-1 block text-[11px] text-[#777777] dark:text-slate-400">
                          {[row.department_name, row.requester_name].filter(Boolean).join(", ") || "—"}
                        </span>
                      </td>
                    ) : (
                      <td className="min-w-[180px] px-5 py-4">
                        {kind === "returned" ? say(row.stock_status) : say(row.reason_code)}
                        {row.reason && <span className="mt-1 block text-[11px] text-[#777777] dark:text-slate-400">{row.reason}</span>}
                      </td>
                    )}
                    {kind === "returned" && (
                      <td className="min-w-[180px] px-5 py-4">
                        {row.supplier_name || "—"}
                        {row.grn_number && (
                          <span className="mt-1 block text-[11px]">
                            {canOpenGrn && row.grn_id ? (
                              <Link href={`/inventory/stock-in/${row.grn_id}`} className="font-semibold text-[#233353] hover:underline dark:text-sky-300">
                                {row.grn_number}
                              </Link>
                            ) : (
                              row.grn_number
                            )}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-5 py-4 text-[12px]">{row.warehouse_name || "—"}</td>
                    <td className="px-5 py-4 text-[12px]">{row.created_by_name || "—"}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-[12px]">
                      {stage === "out" ? (
                        <>
                          {formatDateTime(row.posted_at)}
                          {row.approved_by_name && (
                            <span className="mt-1 block text-[11px] text-[#777777] dark:text-slate-400">by {row.approved_by_name}</span>
                          )}
                        </>
                      ) : (
                        formatDateTime(row.submitted_at)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-slate-100 px-5 py-2 dark:border-[#17304a]">
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={total}
            totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
            onPageChange={setPage}
            noun="lines"
          />
        </div>
      </TableCard>
    </>
  );
}
