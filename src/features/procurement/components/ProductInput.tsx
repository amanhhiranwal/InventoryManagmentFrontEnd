"use client";

/* The product box of a pre-requisition line: type anything, or pick a
 * catalogue product from the suggestions, which also fills its
 * specification and category (and its code, so stock can be matched). */

import { useEffect, useId, useRef, useState } from "react";

import { requisitionProductsApi } from "../api/procurement.api";

export type CatalogueProduct = Awaited<ReturnType<typeof requisitionProductsApi>>[number];

export default function ProductInput({
  value,
  companyId,
  onType,
  onPick,
  className,
  label,
}: {
  value: string;
  /** Suggestions are the chosen company's catalogue; without one, none. */
  companyId: string;
  onType: (text: string) => void;
  onPick: (product: CatalogueProduct) => void;
  className: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<CatalogueProduct[]>([]);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const latest = useRef(0);

  useEffect(() => {
    if (!open || !companyId) return;
    const request = ++latest.current;
    const timer = setTimeout(() => {
      requisitionProductsApi(companyId, value.trim())
        .then((answer) => {
          if (request !== latest.current) return;
          setRows(answer);
          setFailed(false);
          setActive(-1);
        })
        .catch(() => {
          if (request !== latest.current) return;
          setRows([]);
          setFailed(true);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [open, companyId, value]);

  const shown = open && companyId && (rows.length > 0 || failed);

  const pick = (product: CatalogueProduct) => {
    onPick(product);
    setOpen(false);
  };

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-label={label}
        aria-expanded={Boolean(shown)}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className={className}
        placeholder={'e.g. 86" Interactive Flat Panel'}
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setOpen(true);
          onType(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") return setOpen(false);
          if (!shown || !rows.length) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((i) => (i + step + rows.length) % rows.length);
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            pick(rows[active]);
          }
        }}
      />
      {shown && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 top-full z-50 mt-1 max-h-60 w-full min-w-[260px] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-[#17304a] dark:bg-[#071929]"
        >
          {failed && <li className="px-3 py-2 text-[11px] text-rose-600">Suggestions could not be loaded.</li>}
          {rows.map((product, i) => (
            <li
              key={product.sku}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              /* mousedown, so the pick happens before the box loses focus */
              onMouseDown={(event) => {
                event.preventDefault();
                pick(product);
              }}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-slate-100 dark:bg-[#17304a]" : "hover:bg-slate-50 dark:hover:bg-[#0b2034]"}`}
            >
              <span className="block truncate text-[12px] font-medium text-slate-800 dark:text-white">{product.name}</span>
              <span className="block truncate text-[10px] text-slate-400">
                {[product.sku, product.category].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
