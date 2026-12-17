"use client";

/* The pieces of the pre-requisition and purchase requisition views, as the
 * design draws them: the "label: value" blocks, the side column's product
 * quantities and budget check, and remarks with their history. */

import { ReactNode, Ref, useState } from "react";
import { FiBox, FiCalendar, FiClock, FiInfo } from "react-icons/fi";

import { SectionCard } from "@/components/crm/DetailSections";
import { formatDate, formatDateTime } from "@/lib/datetime";

import type { Requisition, RequisitionItem } from "../api/procurement.api";
import DataList, { type Column } from "./DataList";
import { money } from "./shared";

export const COLUMN_CARD = "h-fit min-w-0 space-y-8 rounded-xl bg-white p-5 dark:border dark:border-[#17304a] dark:bg-[#071929]";

export function InfoRow({ label, value, className = "" }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={`flex items-start gap-2 ${className}`}>
      <dt className="w-[140px] shrink-0 text-[12px] text-[#777777] dark:text-slate-400">{label}:</dt>
      <dd className="min-w-0 text-[12px] font-semibold text-[#141414] [overflow-wrap:anywhere] dark:text-white">
        {value === null || value === undefined || value === "" ? "-" : value}
      </dd>
    </div>
  );
}

/** A delivery address read-only, field by field in the order it is filled in.
 *  An address kept only as text (saved before the fields) is shown as it is. */
export function DeliveryInfo({ item, products }: { item: RequisitionItem; products?: string[] }) {
  const fields = item.delivery_fields;
  return (
    <dl className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
      {products && <InfoRow className="md:col-span-2" label="For" value={products.join(", ")} />}
      <InfoRow className="md:col-span-2" label="Deliver To" value={item.delivery_location || (item.delivery_address ? "Another address" : "")} />
      {fields ? (
        <>
          <InfoRow label="Street Address" value={[fields.line1, fields.line2].filter(Boolean).join(", ")} />
          <InfoRow label="PIN / ZIP Code" value={fields.pincode} />
          <InfoRow label="City" value={fields.city} />
          <InfoRow label="State / Province" value={fields.state} />
          <InfoRow label="Country" value={fields.country} />
        </>
      ) : (
        <InfoRow className="md:col-span-2" label="Address" value={item.delivery_address && <span className="whitespace-pre-line">{item.delivery_address}</span>} />
      )}
    </dl>
  );
}

/** Two columns of "label: value", filled top to bottom. */
export function InfoColumns({ left, right }: { left: [string, ReactNode][]; right: [string, ReactNode][] }) {
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
      {[left, right].map((rows, i) => (
        <dl key={i} className="space-y-3">
          {rows.map(([label, value]) => (
            <InfoRow key={label} label={label} value={value} />
          ))}
        </dl>
      ))}
    </div>
  );
}

export function ProjectInformation({ pr }: { pr: Requisition }) {
  if (!pr.project) return null;
  return (
    <SectionCard icon={<FiInfo size={15} />} title="Project Information">
      <InfoColumns
        left={[
          ["Project ID", `#${pr.project.project_code}`],
          ["Created Date", pr.project.created_at ? formatDate(pr.project.created_at) : ""],
        ]}
        right={[
          ["Project Name", pr.project.name],
          ["Budget Allotted", pr.project.budget != null ? money(pr.project.budget) : ""],
        ]}
      />
    </SectionCard>
  );
}

export function RequestedItems({ items }: { items: RequisitionItem[] }) {
  const columns: Column<RequisitionItem>[] = [
    { header: "S.No", cell: (item) => item.line_no, width: "w-[56px]" },
    {
      header: "Product",
      primary: true,
      cell: (item) => (
        <>
          <span className="font-medium">{item.product_name}</span>
          {item.sku && <span className="mt-0.5 block text-[11px] text-[#777777]">{item.sku}</span>}
        </>
      ),
    },
    { header: "Specification", cell: (item) => <span className="whitespace-pre-line">{item.specification || "—"}</span> },
    { header: "Category", cell: (item) => item.category || "—" },
    { header: "Required Qty", align: "right", nowrap: true, primary: true, cell: (item) => `${item.quantity} ${item.uom}` },
  ];
  return (
    <SectionCard icon={<FiBox size={15} />} title="Requested Items">
      <DataList dense rows={items} columns={columns} rowKey={(item) => item.id ?? item.product_name} />
    </SectionCard>
  );
}

/** "Allotted Products" / "Raising PR Against": names, quantities, total. */
export function QuantityList({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: { key: string | number; name: string; detail?: string | null; quantity: number }[];
  empty: string;
}) {
  return (
    <div>
      <h3 className="mb-2 text-[12px] text-[#777777] dark:text-slate-400">{title}</h3>
      <div className="overflow-hidden rounded-lg border border-[#ececec] dark:border-[#17304a]">
        {rows.length === 0 ? (
          <p className="px-3 py-3 text-[12px] text-slate-400">{empty}</p>
        ) : (
          <>
            <ul className="space-y-2 px-3 py-3">
              {rows.map((row) => (
                <li key={row.key} className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-[12px] font-semibold text-[#141414] dark:text-white">{row.name}</span>
                    {row.detail && <span className="block truncate text-[10px] text-[#777777]">{row.detail}</span>}
                  </span>
                  <span className="pr-2 text-[12px] tabular-nums">{row.quantity}</span>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between bg-[#f6f6f6] px-3 py-2 text-[12px] dark:bg-[#0b2034]">
              <span>Total</span>
              <span className="pr-2 font-semibold tabular-nums">{rows.reduce((sum, row) => sum + row.quantity, 0)}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function BudgetCheck({ budget }: { budget: NonNullable<Requisition["budget"]> }) {
  const share = budget.allotted ? Math.round((budget.this_purchase / budget.allotted) * 100) : 0;
  const over = budget.left < 0;
  return (
    <div>
      <h3 className="mb-2 text-[12px] text-[#777777] dark:text-slate-400">Budget Check</h3>
      <div className="space-y-2 rounded-lg border border-[#ececec] p-3 dark:border-[#17304a]">
        <p className="flex items-center justify-between text-[12px]">
          <span>Budget allotted</span>
          <span className="font-semibold">{money(budget.allotted)}</span>
        </p>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-[#17304a]" aria-hidden>
          <div className={`h-full ${over ? "bg-rose-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(share, 100)}%` }} />
        </div>
        <p className="flex items-center justify-between text-[11px]">
          <span className="text-[#777777]">This PR uses {share}%</span>
          <span className={over ? "font-semibold text-rose-600" : "font-semibold text-emerald-600"}>
            {over ? `${money(-budget.left)} over` : `${money(budget.left)} left`}
          </span>
        </p>
        {budget.used_by_others > 0 && <p className="text-[11px] text-[#777777]">{money(budget.used_by_others)} on other requisitions of this project.</p>}
      </div>
    </div>
  );
}

/** The design's "PR Summary": each line's estimate and the total. */
export function PrSummary({
  rows,
  total,
  title = "PR Summary",
  totalLabel = "Est. Total",
}: {
  rows: { key: string | number; name: string; detail?: string | null; quantity: number | string; amount: number }[];
  total: number;
  title?: string;
  totalLabel?: string;
}) {
  return (
    <div>
      <h3 className="mb-2 text-[12px] text-[#777777] dark:text-slate-400">{title}</h3>
      <div className="overflow-hidden rounded-lg border border-[#ececec] dark:border-[#17304a]">
        <ul className="space-y-2 px-3 py-3">
          {rows.length === 0 && <li className="text-[12px] text-slate-400">No products yet.</li>}
          {rows.map((row) => (
            <li key={row.key} className="flex items-start justify-between gap-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-semibold text-[#141414] dark:text-white">{row.name}</span>
                <span className="block truncate text-[10px] text-[#777777]">{row.detail}</span>
              </span>
              <span className="shrink-0 text-[11px] text-[#777777]">x{row.quantity || 0}</span>
              <span className="shrink-0 text-[12px] tabular-nums">{money(row.amount)}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between bg-[#f6f6f6] px-3 py-2 text-[12px] dark:bg-[#0b2034]">
          <span>{totalLabel}</span>
          <span className="font-semibold tabular-nums">{money(total)}</span>
        </div>
      </div>
    </div>
  );
}

export const REMARK_BOX =
  "w-full rounded-lg border border-[#d1d1d1] bg-[#f3f3f3] p-2.5 text-[12px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

/** A remark box, and what has been said and done, newest first. The text is
 *  the page's, so a screen with its own send button can send it along. */
export function Remarks({
  pr,
  value,
  onChange,
  onAdd,
  inputRef,
  placeholder = "Add a remark for this request",
  closed = false,
}: {
  pr: Requisition;
  value: string;
  onChange: (text: string) => void;
  onAdd: (remarks: string) => Promise<boolean>;
  inputRef?: Ref<HTMLTextAreaElement>;
  placeholder?: string;
  /** A closed request takes no more remarks; only its history shows. */
  closed?: boolean;
}) {
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    setSaving(true);
    try {
      if (await onAdd(value.trim())) onChange("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {!closed && (
        <form onSubmit={submit}>
          <label className="mb-1.5 block text-[12px] text-[#777777] dark:text-slate-400" htmlFor="pr-remark">Remarks</label>
          <textarea
            id="pr-remark"
            ref={inputRef}
            rows={3}
            maxLength={2000}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            className={REMARK_BOX}
          />
          {value.trim() && (
            <div className="mt-2 flex justify-end">
              <button type="submit" disabled={saving} className="h-8 rounded-lg bg-[#273756] px-3 text-[12px] font-semibold text-white disabled:opacity-50">
                {saving ? "Saving..." : "Add Remark"}
              </button>
            </div>
          )}
        </form>
      )}
      <SectionCard icon={<FiClock size={15} />} title="Remarks History">
        {!pr.activity?.length ? (
          <p className="text-[12px] text-slate-400">Nothing yet.</p>
        ) : (
          <ol className="relative ml-1 max-h-[420px] space-y-3 overflow-y-auto border-l border-slate-200 pl-4 dark:border-[#17304a]">
            {pr.activity.map((row) => (
              <li key={row.id} className="relative rounded-lg bg-[#f6f6f6] p-3 dark:bg-[#0b2034]">
                <span aria-hidden className="absolute -left-[20px] top-3 h-2 w-2 rounded-full bg-slate-300" />
                <p className="text-[12px] text-[#141414] [overflow-wrap:anywhere] dark:text-white">{row.remarks || row.action}</p>
                {row.actor_name && <p className="mt-1 text-[11px] font-semibold">by- {row.actor_name}</p>}
                <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
                  <FiCalendar size={9} /> {row.created_at ? formatDateTime(row.created_at) : ""}
                  {row.remarks ? ` · ${row.action}` : ""}
                </p>
              </li>
            ))}
          </ol>
        )}
      </SectionCard>
    </div>
  );
}
