"use client";

/* The pieces the procurement forms share - the pre-requisition, the purchase
 * requisition and the direct PO - so a fix to any of them lands once: "label:
 * value" rows, the priority chips, the quantity stepper, a line's delivery
 * address and the purchase type with its "Others" box. */

import { ReactNode, useEffect, useState } from "react";
import { FiMinus, FiPlus } from "react-icons/fi";

import { getStatesApi } from "@/features/locations/api/locations.api";
import { pinError } from "@/lib/fieldChecks";

import type { AddressParts, DeliveryWarehouse, Option, RequisitionItem } from "../api/procurement.api";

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
  bare = false,
}: {
  value: string;
  onChange: (next: string) => void;
  /** What is being counted, for screen readers. */
  name: string;
  min?: number;
  /** The number without a box between the two buttons. */
  bare?: boolean;
}) {
  const number = Number(value) || 0;
  const step = (by: number) => {
    const next = Math.max(min, number + by);
    onChange(next ? String(next) : "");
  };
  const button = `flex h-7 ${bare ? "w-7" : "w-6"} shrink-0 items-center justify-center rounded-md border border-slate-200 disabled:opacity-30 dark:border-[#17304a]`;
  const box = bare
    ? "field-compact w-9 rounded-md bg-transparent py-1.5 text-center text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-[#233353] dark:text-white"
    : `${CELL} !w-12 text-center`;
  return (
    <span className="flex items-center gap-1">
      <button type="button" aria-label={`Fewer of ${name}`} disabled={number <= min} onClick={() => step(-1)} className={button}>
        <FiMinus size={10} />
      </button>
      <input
        aria-label={`Quantity of ${name}`}
        inputMode="decimal"
        placeholder="0"
        className={box}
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

const NO_PARTS: AddressParts = { line1: "", line2: "", city: "", state: "", pincode: "" };

export interface Delivery {
  /** "", a warehouse id, or OTHERS. */
  choice: string;
  /** The place's name, typed for OTHERS. */
  name: string;
  /** A warehouse's address, filled in when it is chosen. */
  address: string;
  /** An address typed in for OTHERS. */
  parts: AddressParts;
}

export const deliveryOf = (item?: RequisitionItem | null): Delivery => {
  const choice = item?.delivery_location_id || (item?.delivery_location ? OTHERS : "");
  /* An address saved as one block of text, before it had parts: its first line
     goes into line 1 and the rest into line 2, to be split up by hand. */
  const [first = "", ...rest] = choice === OTHERS && !item?.delivery_parts && item?.delivery_address ? item.delivery_address.split("\n") : [];
  return {
    choice,
    name: item?.delivery_location_id ? "" : item?.delivery_location || "",
    address: item?.delivery_address || "",
    parts: { ...NO_PARTS, ...(item?.delivery_parts || {}), ...(first ? { line1: first, line2: rest.join(", ") } : {}) },
  };
};

export const deliveryBody = (value: Delivery) => {
  const warehouse = value.choice && value.choice !== OTHERS ? value.choice : null;
  const others = !warehouse && value.choice === OTHERS;
  return {
    delivery_location_id: warehouse,
    delivery_location: others ? value.name : null,
    /* A typed-in address goes as its parts; the server lays them out as text. */
    delivery_parts: others ? value.parts : null,
    delivery_address: others ? "" : value.address,
  };
};

/** What is wrong with a line's delivery address, or null when it is complete. */
export const deliveryProblem = (value: Delivery): string | null => {
  if (!value.choice) return "choose the delivery address";
  if (value.choice !== OTHERS) return value.address.trim() ? null : "the warehouse has no address on record";
  const { line1, city, state, pincode } = value.parts;
  if (!value.name.trim()) return "enter the location name";
  if (!line1.trim()) return "enter address line 1";
  if (!city.trim()) return "enter the city";
  if (!state.trim()) return "select the state";
  return pinError(pincode, { required: true });
};

export const deliveryMissing = (value: Delivery) => deliveryProblem(value) !== null;

/* The States master, fetched once for every line of every form. */
let stateNames: Promise<string[]> | null = null;
const loadStates = () => {
  stateNames ??= getStatesApi()
    .then((list) => list.map((state) => state.name).filter(Boolean))
    .catch(() => {
      stateNames = null;
      return [] as string[];
    });
  return stateNames;
};

const PART_LABEL = "mb-0.5 block text-[11px] text-[#777777] dark:text-slate-400";

/** One line's delivery: a warehouse of the company, whose address shows as it
 *  is on record, or Others, typed in as line 1, line 2, city, state and PIN. */
export function DeliveryCell({
  value,
  stores,
  onChange,
  name,
  companyChosen = true,
}: {
  value: Delivery;
  stores: DeliveryWarehouse[];
  onChange: (next: Delivery) => void;
  /** The product, for screen readers. */
  name: string;
  /** False while the form has no company yet, so no warehouse can be offered. */
  companyChosen?: boolean;
}) {
  const [states, setStates] = useState<string[]>([]);
  useEffect(() => {
    if (value.choice !== OTHERS) return;
    let live = true;
    loadStates().then((list) => live && setStates(list));
    return () => {
      live = false;
    };
  }, [value.choice]);

  /* A saved warehouse that is no longer offered has to be chosen again. */
  const known = value.choice === OTHERS || stores.some((w) => w.id === value.choice);
  const choose = (choice: string) => {
    const store = stores.find((w) => w.id === choice);
    onChange({ ...value, choice, address: store ? store.address : "" });
  };
  const part = (key: keyof AddressParts, text: string) => onChange({ ...value, parts: { ...value.parts, [key]: text } });
  const pinProblem = pinError(value.parts.pincode);
  /* A state saved before the master listed it is still shown. */
  const stateChoices = value.parts.state && !states.includes(value.parts.state) ? [value.parts.state, ...states] : states;
  const id = (key: string) => `${key}-${name.replace(/\W+/g, "-")}`;

  return (
    <div className="space-y-1.5">
      <select aria-label={`Delivery address of ${name}`} className={CELL} value={known ? value.choice : ""} onChange={(event) => choose(event.target.value)}>
        <option value="">Delivery Address</option>
        {stores.map((w) => (
          <option key={w.id} value={w.id}>{w.name}</option>
        ))}
        <option value={OTHERS}>Others</option>
      </select>
      {!value.choice && (
        <p className="text-[11px] text-[#777777] dark:text-slate-400">
          {!companyChosen
            ? "Choose the company above to see its warehouses, or pick Others to type an address."
            : stores.length === 0
              ? "This company has no warehouse on record. Pick Others to type an address."
              : "Pick a warehouse, or Others to type an address."}
        </p>
      )}
      {value.choice && value.choice !== OTHERS && (
        <p className="whitespace-pre-line rounded-md bg-slate-50 px-2 py-1.5 text-[12px] text-[#141414] dark:bg-[#0b2034] dark:text-slate-200">
          {value.address || "This warehouse has no address on record."}
        </p>
      )}
      {value.choice === OTHERS && (
        <div className="grid grid-cols-1 gap-x-2 gap-y-1.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={PART_LABEL} htmlFor={id("loc")}>Location name *</label>
            <input id={id("loc")} className={CELL} maxLength={300} placeholder="e.g. Client site, Noida" value={value.name} onChange={(event) => onChange({ ...value, name: event.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={PART_LABEL} htmlFor={id("line1")}>Address line 1 *</label>
            <input id={id("line1")} className={CELL} maxLength={200} placeholder="House / plot no., building, street" autoComplete="address-line1" value={value.parts.line1} onChange={(event) => part("line1", event.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={PART_LABEL} htmlFor={id("line2")}>Address line 2</label>
            <input id={id("line2")} className={CELL} maxLength={200} placeholder="Area, landmark (optional)" autoComplete="address-line2" value={value.parts.line2} onChange={(event) => part("line2", event.target.value)} />
          </div>
          <div>
            <label className={PART_LABEL} htmlFor={id("city")}>City *</label>
            <input id={id("city")} className={CELL} maxLength={200} autoComplete="address-level2" value={value.parts.city} onChange={(event) => part("city", event.target.value)} />
          </div>
          <div>
            <label className={PART_LABEL} htmlFor={id("state")}>State *</label>
            {stateChoices.length ? (
              <select id={id("state")} className={CELL} value={value.parts.state} onChange={(event) => part("state", event.target.value)}>
                <option value="">Select state</option>
                {stateChoices.map((state) => (
                  <option key={state} value={state}>{state}</option>
                ))}
              </select>
            ) : (
              <input id={id("state")} className={CELL} maxLength={200} autoComplete="address-level1" value={value.parts.state} onChange={(event) => part("state", event.target.value)} />
            )}
          </div>
          <div>
            <label className={PART_LABEL} htmlFor={id("pin")}>PIN code *</label>
            <input
              id={id("pin")}
              className={CELL}
              inputMode="numeric"
              maxLength={6}
              autoComplete="postal-code"
              aria-invalid={pinProblem ? true : undefined}
              value={value.parts.pincode}
              onChange={(event) => part("pincode", event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            {pinProblem && <p role="alert" className="mt-0.5 text-[11px] text-rose-600">{pinProblem}</p>}
          </div>
        </div>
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
