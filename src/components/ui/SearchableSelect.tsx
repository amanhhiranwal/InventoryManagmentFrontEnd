"use client";

import React, { useEffect, useRef, useState } from "react";
import { FiChevronDown, FiSearch } from "react-icons/fi";

export interface SearchableOption {
  id: string;
  /** What the closed control shows once this option is picked. */
  name: string;
  /** A second line in the list - a company, a contact, a total. */
  hint?: string;
  /** Extra words the search should match but the label need not show. */
  keywords?: string;
}

/**
 * A single-select dropdown you can type into.
 *
 * Built for lists long enough that scrolling stops working - picking an
 * opportunity out of hundreds, say - where a plain <select> leaves you
 * hunting by eye. The panel filters as you type across the label, the hint
 * and any extra keywords. With ``onSearch`` the caller does the filtering
 * (a list too long to send whole): it is told what was typed and passes
 * back the matching options.
 */
export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Select...",
  emptyLabel = "Nothing matches that.",
  className = "",
  buttonClassName = "",
  disabled = false,
  id,
  onSearch,
}: {
  options: SearchableOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
  buttonClassName?: string;
  disabled?: boolean;
  /** For a <label htmlFor> that names the control. */
  id?: string;
  onSearch?: (term: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  /* The search box takes focus as the panel opens, so picking one is all
     keyboard: click, type, Enter. */
  useEffect(() => {
    if (open) {
      setSearch("");
      onSearch?.("");
      searchRef.current?.focus();
    }
    // Only opening resets the search; onSearch may change every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const needle = onSearch ? "" : search.trim().toLowerCase();
  const matches = needle
    ? options.filter((option) =>
        `${option.name} ${option.hint || ""} ${option.keywords || ""}`
          .toLowerCase()
          .includes(needle),
      )
    : options;

  const selected = options.find((option) => option.id === value);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const pick = (id: string) => {
    onChange(id);
    close();
  };

  /* Arrow keys move through the list; Escape shuts it. */
  const onKeys = (event: React.KeyboardEvent) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(containerRef.current?.querySelectorAll<HTMLElement>("[data-option]") || []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "ArrowDown" ? at + 1 : at - 1;
    if (next < 0) searchRef.current?.focus();
    else items[Math.min(next, items.length - 1)]?.focus();
  };

  return (
    <div
      ref={containerRef}
      className={`relative ${className}`}
      onKeyDown={onKeys}
      onBlur={(event) => {
        /* Tabbing away shuts it. A click that takes no focus (Safari
           buttons) reports no target, and is left to the click. */
        const next = event.relatedTarget as Node | null;
        if (next && !containerRef.current?.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((was) => !was)}
        className={`flex w-full items-center justify-between gap-2 text-left outline-none disabled:opacity-50 ${buttonClassName}`}
      >
        <span className={selected ? "" : "text-slate-400"}>
          {selected ? selected.name : placeholder}
        </span>
        <FiChevronDown size={12} className="shrink-0 text-slate-400" />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-[80] mt-1 w-full min-w-[260px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-[#17304a] dark:bg-[#071929]">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 dark:border-[#17304a]">
            <FiSearch size={12} className="shrink-0 text-slate-400" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                onSearch?.(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (matches.length) pick(matches[0].id);
                }
              }}
              aria-label="Search"
              placeholder="Search..."
              className="w-full bg-transparent text-[11px] text-slate-700 outline-none placeholder:text-slate-400 dark:text-white"
            />
          </div>

          <div className="max-h-60 overflow-y-auto py-1">
            {matches.length === 0 ? (
              <p className="px-3 py-3 text-center text-[10px] italic text-slate-400">
                {emptyLabel}
              </p>
            ) : (
              matches.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  data-option
                  onClick={() => pick(option.id)}
                  className={`block w-full px-3 py-2 text-left outline-none transition hover:bg-slate-50 focus-visible:bg-slate-100 dark:hover:bg-[#0b2034] dark:focus-visible:bg-[#17304a] ${
                    option.id === value ? "bg-slate-50 dark:bg-[#0b2034]" : ""
                  }`}
                >
                  <span className="block truncate text-[11px] font-semibold text-slate-700 dark:text-white">
                    {option.name}
                  </span>
                  {option.hint && (
                    <span className="block truncate text-[10px] text-slate-400">
                      {option.hint}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
