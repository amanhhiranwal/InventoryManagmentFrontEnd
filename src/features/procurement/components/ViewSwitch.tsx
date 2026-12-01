"use client";

/* Two or more views of one page (Orders | Calendar), as the segmented
 * switch Stock Out uses. Each view is a link, so it can be bookmarked and
 * the back button returns to it. */

import Link from "next/link";

export default function ViewSwitch<V extends string>({
  label,
  views,
  active,
  href,
}: {
  /** What the views are of, for screen readers: "Purchase Orders view". */
  label: string;
  views: { value: V; label: string }[];
  active: V;
  href: (view: V) => string;
}) {
  return (
    <nav aria-label={label} className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-1 dark:border-[#17304a] dark:bg-[#071929]">
      {views.map((v) => (
        <Link
          key={v.value}
          href={href(v.value)}
          replace
          aria-current={active === v.value ? "page" : undefined}
          className={`rounded-md px-4 py-1.5 text-[13px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#233353] ${
            active === v.value
              ? "bg-[#F1F5F9] font-semibold text-[#233353] dark:bg-[#0d2336] dark:text-white"
              : "text-[#777777] hover:text-[#233353] dark:text-slate-400"
          }`}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}
