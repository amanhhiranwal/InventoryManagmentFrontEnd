"use client";

/* The pieces the procurement forms share - the pre-requisition, the purchase
 * requisition and the direct PO - so a fix to any of them lands once: "label:
 * value" rows, the priority chips, the quantity stepper, a line's delivery
 * address and the purchase type with its "Others" box. */

import { ReactNode } from "react";
import { FiMinus, FiPlus } from "react-icons/fi";

import type { DeliveryWarehouse, Option, RequisitionItem } from "../api/procurement.api";

/** A compact input inside a table of lines. */
export const CELL =
  "field-compact w-full rounded-md border border-[#d1d1d1] bg-white px-2 py-2 text-[12px] outline-none focus:border-[#233353] disabled:bg-[#f6f6f6] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

/** "label: value" as the design's Requester Information. */
export function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <dt className="w-[120px] shrink-0 text-[12px] text-[#777777] sm:w-[150px] dark:text-slate-400">{label}:</dt>
      <dd className="min-w-0 flex-1 text-[12px] font-semibold text-[#141414] [overflow-wrap:anywhere] dark:text-white">{children || "-"}</dd>
    </div>
  );
}

const PRIORITY_TONE: Record<string, string> = {
  HIGH: "bg-rose-50 text-rose-600 dark:bg-rose-950/30",
  NORMAL: "bg-amber-50 text-amber-600 dark:bg-amber-950/30",
  LOW: "bg-slate-100 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300",
};

export function PriorityChips({ options, value, onChange }: { options: Option[]; value: string; onChange: (priority: string) => void }) {
  return (
    <div role="group" aria-label="Priority" className="flex flex-wrap gap-2">
      {[...options].reverse().map((option) => {
        const chosen = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={chosen}
            onClick={() => onChange(option.value)}
            className={`rounded-md border px-3 py-1.5 text-[13px] font-medium ${PRIORITY_TONE[option.value] || ""} ${chosen ? "border-current" : "border-transparent opacity-70 hover:opacity-100"}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** − quantity +. The value stays a string, so an empty box stays empty. */
export function QtyStepper({
  value,
  onChange,
  name,
  min = 0,
}: {
  value: string;
  onChange: (next: string) => void;
  /** What is being counted, for screen readers. */
  name: string;
  min?: number;
}) {
  const number = Number(value) || 0;
  const step = (by: number) => {
    const next = Math.max(min, number + by);
    onChange(next ? String(next) : "");
  };
  const button = "flex h-7 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 disabled:opacity-30 dark:border-[#17304a]";
  return (
    <span className="flex items-center gap-1">
      <button type="button" aria-label={`Fewer of ${name}`} disabled={number <= min} onClick={() => step(-1)} className={button}>
        <FiMinus size={10} />
      </button>
      <input
        aria-label={`Quantity of ${name}`}
        inputMode="decimal"
        placeholder="0"
        className={`${CELL} !w-12 text-center`}
        value={value}
        onChange={(event) => /^\d*\.?\d*$/.test(event.target.value) && onChange(event.target.value)}
      />
      <button type="button" aria-label={`More of ${name}`} onClick={() => step(1)} className={button}>
        <FiPlus size={10} />
      </button>
    </span>
  );
}

/** The delivery choice that is not one of the warehouses. */
const OTHERS = "OTHERS";

export interface Delivery {
  /** "", a warehouse id, or OTHERS. */
  choice: string;
  /** The place's name, typed for OTHERS. */
  name: string;
  address: string;
}

export const deliveryOf = (item?: RequisitionItem | null): Delivery => ({
  choice: item?.delivery_location_id || (item?.delivery_location ? OTHERS : ""),
  name: item?.delivery_location_id ? "" : item?.delivery_location || "",
  address: item?.delivery_address || "",
});

export const deliveryBody = (value: Delivery) => {
  const warehouse = value.choice && value.choice !== OTHERS ? value.choice : null;
  return {
    delivery_location_id: warehouse,
    delivery_location: !warehouse && value.choice === OTHERS ? value.name : null,
    delivery_address: value.address,
  };
};

export const deliveryMissing = (value: Delivery) =>
  !value.choice || !value.address.trim() || (value.choice === OTHERS && !value.name.trim());

/** One line's delivery: a warehouse of the company, or Others, and the
 *  complete address. */
export function DeliveryCell({
  value,
  stores,
  onChange,
  name,
}: {
  value: Delivery;
  stores: DeliveryWarehouse[];
  onChange: (next: Delivery) => void;
  /** The product, for screen readers. */
  name: string;
}) {
  /* A saved warehouse that is no longer offered has to be chosen again. */
  const known = value.choice === OTHERS || stores.some((w) => w.id === value.choice);
  const choose = (choice: string) => {
    const store = stores.find((w) => w.id === choice);
    /* An address filled from a warehouse goes with it; a typed one stays. */
    const filled = stores.some((w) => w.address === value.address);
    onChange({ ...value, choice, address: store ? store.address : filled ? "" : value.address });
  };
  return (
    <div className="space-y-1.5">
      <select aria-label={`Delivery address of ${name}`} className={CELL} value={known ? value.choice : ""} onChange={(event) => choose(event.target.value)}>
        <option value="">Delivery Address</option>
        {stores.map((w) => (
          <option key={w.id} value={w.id}>{w.name}</option>
        ))}
        <option value={OTHERS}>Others</option>
      </select>
      {value.choice === OTHERS && (
        <input aria-label={`Location name for ${name}`} className={CELL} maxLength={300} placeholder="Location name" value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} />
      )}
      {value.choice && (
        <textarea aria-label={`Complete address for ${name}`} rows={2} maxLength={600} className={`${CELL} h-auto resize-y`} placeholder="Complete address" value={value.address} onChange={(event) => onChange({ ...value, address: event.target.value })} />
      )}
    </div>
  );
}

export function PurchaseTypeFields({
  idPrefix,
  types,
  value,
  other,
  onChange,
  onOtherChange,
  disabled,
  fieldClass,
  labelClass,
  label = "Purchase Type",
  placeholder,
}: {
  idPrefix: string;
  types: Option[];
  value: string;
  other: string;
  onChange: (type: string) => void;
  onOtherChange: (text: string) => void;
  disabled?: boolean;
  fieldClass: string;
  labelClass: string;
  label?: string;
  /** A first, empty choice, for a form where nothing is picked yet. */
  placeholder?: string;
}) {
  return (
    <>
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-type`}>{label} *</label>
        <select id={`${idPrefix}-type`} className={fieldClass} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {placeholder && <option value="">{placeholder}</option>}
          {types.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
      {value === "OTHER" && (
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-type-other`}>Specify {label} *</label>
          <input
            id={`${idPrefix}-type-other`}
            className={fieldClass}
            maxLength={150}
            value={other}
            disabled={disabled}
            onChange={(e) => onOtherChange(e.target.value)}
          />
        </div>
      )}
    </>
  );
}
