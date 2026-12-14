"use client";

/* The pieces the procurement forms share - the pre-requisition, the purchase
 * requisition and the direct PO - so a fix to any of them lands once: "label:
 * value" rows, the priority chips, the quantity stepper, the delivery address
 * and the purchase type with its "Others" box. */

import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { FiCalendar, FiMinus, FiPlus } from "react-icons/fi";

import { getStatesApi } from "@/features/locations/api/locations.api";
import { pinError } from "@/lib/fieldChecks";
import { COUNTRIES, regionBelongsTo, regionsFor } from "@/lib/regions";

import type { AddressParts, DeliveryWarehouse, Option, RequisitionItem } from "../api/procurement.api";

/** A compact input inside a table of lines. */
export const CELL =
  "field-compact w-full rounded-md border border-[#d1d1d1] bg-white px-2 py-2 text-[12px] outline-none focus:border-[#233353] disabled:bg-[#f6f6f6] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

/** A column heading of a table of lines, ruled off from the next as the design draws it. */
export const LINE_HEAD = "border-r border-[#e4e4e4] px-2.5 py-3.5 last:border-r-0 dark:border-[#17304a]";
/** The boxes of a line are one height, so they sit level. */
export const LINE_BOX = `${CELL} h-11 !rounded-lg`;

/** A line's tax, typed as a percentage. */
export function TaxBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <span className="relative block">
      <input className={`${LINE_BOX} pr-6`} type="number" min="0" max="100" step="any" placeholder="-" value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-[#999999]" aria-hidden>%</span>
    </span>
  );
}

/** A date with the design's calendar button beside it. */
export function DateBox({ id, value, min, onChange, className }: { id: string; value: string; min?: string; onChange: (value: string) => void; className: string }) {
  const box = useRef<HTMLInputElement>(null);
  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        aria-label="Open the calendar"
        onClick={() => (box.current?.showPicker ? box.current.showPicker() : box.current?.focus())}
        className="flex h-[39px] w-10 shrink-0 items-center justify-center rounded-lg border border-[#d1d1d1] bg-white text-[#474747] hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-300"
      >
        <FiCalendar size={15} />
      </button>
      <input ref={box} id={id} type="date" min={min} className={`${className} min-w-0 [&::-webkit-calendar-picker-indicator]:hidden`} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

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

/** The delivery choice that is not one of the warehouses: a typed-in address. */
const OTHERS = "OTHERS";

const NO_PARTS: AddressParts = { line1: "", line2: "", city: "", state: "", pincode: "", country: "India" };

export interface Delivery {
  /** "", a warehouse id, or OTHERS. */
  choice: string;
  /** The name a typed-in address was saved with, kept until the address changes. */
  name: string;
  /** A warehouse's address, filled in when it is chosen. */
  address: string;
  /** A typed-in address. */
  parts: AddressParts;
}

export const deliveryOf = (item?: RequisitionItem | null): Delivery => {
  const typed = item?.delivery_parts || item?.delivery_location || item?.delivery_address;
  const choice = item?.delivery_location_id || (typed ? OTHERS : "");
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
    delivery_location: (others && value.name) || null,
    /* A typed-in address goes as its parts; the server lays them out as text. */
    delivery_parts: others ? value.parts : null,
    delivery_address: others ? "" : value.address,
  };
};

const inIndia = (country?: string) => !country || country === "India";

/* The server applies the same two shapes. */
const POSTCODE = /^[A-Za-z0-9][A-Za-z0-9 -]{1,11}$/;
const postcodeError = (value: string, country?: string, required = false) => {
  if (inIndia(country)) return pinError(value, { required });
  const text = value.trim();
  if (!text) return required ? "ZIP code is required." : null;
  return POSTCODE.test(text) ? null : "Enter a valid ZIP code.";
};

/** What is wrong with a delivery address, or null when it is complete. */
export const deliveryProblem = (value: Delivery): string | null => {
  if (!value.choice) return "choose a warehouse or Others";
  if (value.choice !== OTHERS) return value.address.trim() ? null : "the warehouse has no address on record";
  const { line1, city, state, pincode, country } = value.parts;
  if (!line1.trim()) return "enter the street address";
  const postcode = postcodeError(pincode, country, true);
  if (postcode) return postcode;
  if (!city.trim()) return "enter the city";
  if (!state.trim()) return "enter the state";
  return country?.trim() ? null : "select the country";
};

const sameDelivery = (a: Delivery, b: Delivery) => JSON.stringify(deliveryBody(a)) === JSON.stringify(deliveryBody(b));

/** The first thing missing from these lines' delivery, worded for a message.
 *  The product is named only when the lines have addresses of their own. */
export const deliveryIssue = (lines: { name: string; delivery: Delivery }[]): string | null => {
  for (const line of lines) {
    const problem = deliveryProblem(line.delivery);
    if (!problem) continue;
    const mixed = lines.some((other) => !sameDelivery(other.delivery, lines[0].delivery));
    return `${mixed ? line.name : "Delivery address"}: ${problem.replace(/\.$/, "")}.`;
  }
  return null;
};

/** Lines with no address yet take the one the others share. */
export const shareDelivery = <T extends { delivery: Delivery }>(lines: T[]): T[] => {
  const given = lines.filter((line) => line.delivery.choice);
  const shared = given[0]?.delivery;
  if (!shared || !given.every((line) => sameDelivery(line.delivery, shared))) return lines;
  return lines.map((line) => (line.delivery.choice ? line : { ...line, delivery: shared }));
};

/* The States master, fetched once for every form. */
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

const ADDRESS_LABEL = "mb-1.5 block text-[12px] text-[#777777] dark:text-slate-400";
const ADDRESS_FIELD =
  "h-11 w-full rounded-lg border border-[#d1d1d1] bg-white px-4 text-[13px] text-[#141414] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

/** A warehouse's record, laid into the address fields. */
const partsOf = (store: DeliveryWarehouse): AddressParts => ({ ...NO_PARTS, ...store.parts, country: store.parts.country || "" });

/** The one delivery address of a purchase requisition: where it goes - a
 *  warehouse of the company, or Others - and then the address fields, filled
 *  from the warehouse's record or typed in. Each line still carries the
 *  address, so `lines` is every line's and a change is for all of them. */
export function DeliveryAddressFields({
  lines,
  stores,
  onChange,
  companyChosen = true,
}: {
  lines: Delivery[];
  stores: DeliveryWarehouse[];
  onChange: (next: Delivery) => void;
  /** False while the form has no company yet, so no warehouse can be offered. */
  companyChosen?: boolean;
}) {
  const id = useId();
  const [states, setStates] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    loadStates().then((list) => live && setStates(list));
    return () => {
      live = false;
    };
  }, []);

  const value = lines[0];
  const store = stores.find((w) => w.id === value.choice);
  const typed = value.choice === OTHERS;
  const parts = store ? partsOf(store) : value.parts;
  const country = parts.country || "";
  /* Lines saved before there was one address for all of them may differ. */
  const mixed = lines.some((line) => !sameDelivery(line, value));
  /* A saved warehouse that is no longer offered has to be chosen again. */
  const gone = Boolean(value.choice) && !typed && !store && stores.length > 0;
  /* Picking from the list starts that choice afresh, so Others is typed from
     empty and never carries another place's address. */
  const choose = (choice: string) => {
    const picked = stores.find((w) => w.id === choice);
    onChange({ choice, name: "", address: picked ? picked.address : "", parts: NO_PARTS });
  };
  /* A changed address is no longer the place its saved name was for. */
  const set = (patch: Partial<AddressParts>) => onChange({ choice: OTHERS, name: "", address: "", parts: { ...value.parts, ...patch } });

  const regions = regionsFor(country, states);
  /* A state saved before the master listed it is still shown. */
  const stateChoices = regions.length && parts.state && !regions.includes(parts.state) ? [parts.state, ...regions] : regions;
  const countries: string[] = country && !(COUNTRIES as readonly string[]).includes(country) ? [country, ...COUNTRIES] : [...COUNTRIES];
  const postcodeProblem = typed ? postcodeError(parts.pincode, country) : null;
  /* A warehouse's address is its record's, so it is shown and not edited here. */
  const box = `${ADDRESS_FIELD} ${store ? "cursor-default bg-[#fafafa] dark:bg-[#0b2034]" : ""}`;

  return (
    <div className="space-y-4">
      {mixed && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <span>The items have different delivery addresses. Changing the address here applies it to every item.</span>
          <button type="button" onClick={() => onChange(value)} className="font-semibold underline underline-offset-2">
            Use the one shown for all
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={ADDRESS_LABEL} htmlFor={`${id}-to`}>Deliver To *</label>
          <select id={`${id}-to`} className={ADDRESS_FIELD} required value={typed || store ? value.choice : ""} onChange={(event) => choose(event.target.value)}>
            <option value="">Select warehouse or Others</option>
            {stores.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
            <option value={OTHERS}>Others</option>
          </select>
          {gone ? (
            <p role="alert" className="mt-1.5 whitespace-pre-line text-[11px] text-rose-600">
              The warehouse saved here is no longer offered. Choose again.
              {value.address ? `\nSaved address: ${value.address}` : ""}
            </p>
          ) : (
            <p className="mt-1.5 text-[11px] text-[#777777] dark:text-slate-400">
              {store
                ? "The address on the warehouse's record. Choose Others to type a different one."
                : typed
                  ? "Type the address below."
                  : !companyChosen
                    ? "Choose the company above to see its warehouses."
                    : stores.length === 0
                      ? "This company has no warehouse on record. Choose Others to type an address."
                      : "The address fills in from the warehouse you pick."}
            </p>
          )}
        </div>

        {(typed || store) && (
          <>
            <div>
              <label className={ADDRESS_LABEL} htmlFor={`${id}-street`}>Street Address *</label>
              <input id={`${id}-street`} className={box} readOnly={Boolean(store)} maxLength={200} required autoComplete="street-address" value={[parts.line1, parts.line2].filter(Boolean).join(", ")} onChange={(event) => set({ line1: event.target.value, line2: "" })} />
            </div>
            <div>
              <label className={ADDRESS_LABEL} htmlFor={`${id}-pin`}>PIN / ZIP Code *</label>
              <input
                id={`${id}-pin`}
                className={box}
                readOnly={Boolean(store)}
                required
                inputMode={inIndia(country) ? "numeric" : "text"}
                maxLength={inIndia(country) ? 6 : 12}
                autoComplete="postal-code"
                aria-invalid={postcodeProblem ? true : undefined}
                aria-describedby={postcodeProblem ? `${id}-pin-problem` : undefined}
                value={parts.pincode}
                onChange={(event) => set({ pincode: inIndia(country) ? event.target.value.replace(/\D/g, "").slice(0, 6) : event.target.value })}
              />
              {postcodeProblem && <p id={`${id}-pin-problem`} role="alert" className="mt-1 text-[11px] text-rose-600">{postcodeProblem}</p>}
            </div>
            <div>
              <label className={ADDRESS_LABEL} htmlFor={`${id}-city`}>City *</label>
              <input id={`${id}-city`} className={box} readOnly={Boolean(store)} maxLength={200} required autoComplete="address-level2" value={parts.city} onChange={(event) => set({ city: event.target.value })} />
            </div>
            <div>
              <label className={ADDRESS_LABEL} htmlFor={`${id}-state`}>State / Province *</label>
              {typed && stateChoices.length ? (
                <select id={`${id}-state`} className={box} required value={parts.state} onChange={(event) => set({ state: event.target.value })}>
                  <option value="">Select state</option>
                  {stateChoices.map((state) => (
                    <option key={state} value={state}>{state}</option>
                  ))}
                </select>
              ) : (
                <input id={`${id}-state`} className={box} readOnly={Boolean(store)} maxLength={200} required autoComplete="address-level1" value={parts.state} onChange={(event) => set({ state: event.target.value })} />
              )}
            </div>
            <div className="sm:col-span-2">
              <label className={ADDRESS_LABEL} htmlFor={`${id}-country`}>Country *</label>
              {typed ? (
                <select
                  id={`${id}-country`}
                  className={box}
                  required
                  value={country}
                  onChange={(event) => set({ country: event.target.value, state: regionBelongsTo(event.target.value, parts.state, states) ? parts.state : "" })}
                >
                  <option value="">Select country</option>
                  {countries.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              ) : (
                <input id={`${id}-country`} className={box} readOnly value={country} />
              )}
            </div>
          </>
        )}
      </div>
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
