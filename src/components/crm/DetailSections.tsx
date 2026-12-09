"use client";

/**
 * The pieces a record's detail page is built from, as the sales order lays
 * them out: a section with an icon and a ruled heading, a "label: value"
 * line, and a step of the process shown down the side.
 */

import { ReactNode } from "react";
import { FiCheckCircle, FiClock, FiPlus } from "react-icons/fi";

export function SectionCard({
  icon,
  title,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#f3f3f3] pb-3 dark:border-[#17304a]">
        <div className="flex items-center gap-2.5">
          <span className="text-[18px] text-[#474747] dark:text-slate-300">{icon}</span>

          <h3 className="whitespace-nowrap text-[15px] font-medium text-[#474747] dark:text-white">
            {title}
          </h3>
        </div>

        {action}
      </div>

      {children}
    </section>
  );
}

export function FieldRow({ label, value }: { label: string; value?: unknown }) {
  const text =
    value === null || value === undefined || value === "" ? "-" : String(value);

  return (
    <div className="flex items-start">
      <span className="w-[110px] shrink-0 text-[11px] text-[#777777] dark:text-slate-400">
        {label}:
      </span>

      <span className="text-[11px] font-medium text-[#141414] [overflow-wrap:anywhere] dark:text-white">
        {text}
      </span>
    </div>
  );
}

export function ProcessStep({
  state,
  title,
  caption,
  last,
}: {
  /** "current" is the step the record is sitting on right now. */
  state: "done" | "current" | "todo";
  title: string;
  caption: string;
  last?: boolean;
}) {
  return (
    <div className="relative flex gap-3">
      {!last && (
        <span className="absolute left-[11px] top-6 h-[calc(100%-8px)] w-px bg-slate-200 dark:bg-[#17304a]" />
      )}

      <span
        className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
          state === "done"
            ? "bg-emerald-500 text-white"
            : state === "current"
              ? "bg-amber-400 text-white"
              : "border border-slate-300 bg-white text-slate-300 dark:border-[#17304a] dark:bg-[#071929]"
        }`}
      >
        {state === "done" ? (
          <FiCheckCircle size={13} />
        ) : state === "current" ? (
          <FiClock size={12} />
        ) : (
          <FiPlus size={11} />
        )}
      </span>

      <div className="pb-1">
        <p className="text-[11px] font-bold text-slate-800 dark:text-white">
          {title}
        </p>

        <p className="mt-0.5 text-[10px] text-slate-500">{caption}</p>
      </div>
    </div>
  );
}
