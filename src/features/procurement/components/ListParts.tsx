"use client";

/* What the Pre-Requisition and Purchase Requisition lists share: the search
 * box with its filter panel, and the Requestor and Assigned To cells. */

import { ReactNode, useState } from "react";

import { ListToolbar } from "@/components/crm/ListPageShell";
import { useCloseOnOutsideClick } from "@/components/crm/useCloseOnOutsideClick";

import type { Option, PurchaseOrder, Requisition } from "../api/procurement.api";
import { INPUT, LABEL, initials } from "./shared";

export type ListFilters = { priority: string; purchase_type: string };
export const NO_FILTERS: ListFilters = { priority: "", purchase_type: "" };

const SUB = "mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400";

export function FilterToolbar({
  search,
  onSearchChange,
  value,
  onApply,
  priorities,
  types,
  trailing,
}: {
  search: string;
  onSearchChange: (text: string) => void;
  /** The filters in force; the panel edits a copy until Apply. */
  value: ListFilters;
  onApply: (next: ListFilters) => void;
  priorities: Option[];
  types: Option[];
  trailing?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const holder = useCloseOnOutsideClick(open, () => setOpen(false));
  const apply = (next: ListFilters) => {
    setDraft(next);
    setOpen(false);
    onApply(next);
  };

  return (
    <div className="relative" ref={holder}>
      <ListToolbar
        search={search}
        onSearchChange={onSearchChange}
        placeholder="Search PR"
        activeFilterCount={Object.values(value).filter(Boolean).length}
        onToggleFilters={() => {
          if (!open) setDraft(value);
          setOpen((was) => !was);
        }}
        trailing={trailing}
      />
      {open && (
        <div
          role="dialog"
          aria-label="Filters"
          className="absolute right-0 top-[48px] z-50 w-[420px] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-[#17304a] dark:bg-[#071929]"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL}>Priority</span>
              <select className={INPUT} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })}>
                <option value="">All</option>
                {priorities.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={LABEL}>Requisition Type</span>
              <select className={INPUT} value={draft.purchase_type} onChange={(e) => setDraft({ ...draft, purchase_type: e.target.value })}>
                <option value="">All</option>
                {types.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-5 flex items-center justify-end gap-4 border-t border-slate-100 pt-4 dark:border-[#17304a]">
            <button type="button" onClick={() => apply(NO_FILTERS)} className="text-[11px] font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400">
              Clear All Filter
            </button>
            <button type="button" onClick={() => apply(draft)} className="h-9 rounded-lg bg-[#24395f] px-4 text-[11px] font-semibold text-white">
              Apply Filter
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RequestorCell({ row }: { row: Requisition }) {
  return (
    <>
      <span className="font-medium">{row.requester_name}</span>
      {row.requester_email && <span className={`${SUB} [overflow-wrap:anywhere]`}>{row.requester_email}</span>}
      {row.requester_location && <span className={SUB}>{row.requester_location}</span>}
    </>
  );
}

/** The vendor of a purchase order, with their email and where they are. */
export function VendorCell({ row }: { row: PurchaseOrder }) {
  return (
    <>
      <span className="font-medium">{row.vendor_name}</span>
      {row.vendor_email && <span className={`${SUB} [overflow-wrap:anywhere]`}>{row.vendor_email}</span>}
      {row.vendor_location && <span className={SUB}>{row.vendor_location}</span>}
    </>
  );
}

/** Who has it now: the approver while waiting, else procurement's person. */
export function AssignedCell({
  row,
}: {
  row: { waiting_on?: { approver_label?: string | null } | null; assigned_name?: string | null };
}) {
  const name = row.waiting_on?.approver_label || row.assigned_name;
  if (!name) return <>—</>;
  return (
    <span className="inline-flex max-w-[170px] items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 align-middle text-[11px] font-medium text-slate-700 dark:bg-[#0b2034] dark:text-slate-200">
      <span aria-hidden className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-300 text-[8px] dark:bg-[#17304a]">
        {initials(name)}
      </span>
      <span className="truncate" title={name}>{name}</span>
    </span>
  );
}
