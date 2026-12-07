"use client";

/**
 * The company switcher at the top right.
 *
 * Lists the companies on the person's profile (Users; a super admin sees
 * every company). Picking one narrows the sales records - leads,
 * opportunities, proposals and sales orders - to that company's (and those
 * from before records had a company); every other screen is unchanged. The
 * server checks the pick on every request. "All" is how it was before the
 * switcher. With a single company there is nothing to switch.
 */

import { useEffect, useState } from "react";
import { FaCaretDown } from "react-icons/fa";
import { FiBriefcase } from "react-icons/fi";

import { useAuthStore } from "@/features/auth/store/auth.store";
import { readActiveCompany, useActiveCompanyId, writeActiveCompany } from "@/lib/activeCompany";
import api from "@/lib/axios";

const BOX =
  "h-[31px] max-w-[240px] rounded-md border border-[#c4c4c4] bg-white pl-2.5 pr-7 text-[13px] font-medium text-[#141414] dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200";

export default function CompanySwitcher() {
  const user = useAuthStore((state) => state.user);
  const superAdmin = Boolean(user?.is_super_admin);
  const [companies, setCompanies] = useState<{ id: string; name: string }[] | null>(null);
  const pickedId = useActiveCompanyId(user?.id);
  const picked = companies?.find((c) => c.id === pickedId) ?? null;

  useEffect(() => {
    if (!user?.id) return;
    api
      .get("/api/v1/profile/companies", { skipErrorToast: true })
      .then((res) => {
        const list: { id: string; name: string }[] = res.data?.data || [];
        setCompanies(list);
        // A pick that is no longer on the profile is dropped.
        const current = readActiveCompany(user.id);
        if (current && !list.some((c) => c.id === current.id)) {
          writeActiveCompany(null);
        }
      })
      .catch(() => setCompanies([]));
  }, [user?.id]);

  if (!companies) return <div className={`${BOX} hidden w-40 animate-pulse md:block`} aria-hidden />;

  if (companies.length <= 1 && !superAdmin) {
    return (
      <div className={`${BOX} hidden items-center pr-2.5 md:flex`} title="Your company">
        <span className="truncate">{companies[0]?.name || "No company assigned"}</span>
      </div>
    );
  }

  const choose = (id: string) => {
    const company = companies.find((c) => c.id === id);
    // The open screen reads its data again for it (LayoutWrapper).
    writeActiveCompany(company && user?.id ? { userId: user.id, id: company.id, name: company.name } : null);
  };

  const options = (
    <>
      <option value="">{superAdmin ? "All Companies" : "All My Companies"}</option>
      {companies.map((c) => (
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </>
  );

  return (
    <>
      <label className="relative hidden items-center md:flex">
        <span className="sr-only">Company</span>
        <select
          className={`${BOX} cursor-pointer appearance-none truncate outline-none focus:border-[#233353]`}
          value={pickedId}
          onChange={(e) => choose(e.target.value)}
          title="Switch company"
        >
          {options}
        </select>
        <FaCaretDown size={12} className="pointer-events-none absolute right-2.5 text-[#141414] dark:text-slate-200" />
      </label>

      {/* Phones: an icon with the same native picker laid over it, so the
          phone's own picker opens and it stays a real, focusable select.
          The dot says a company is picked. */}
      <label
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-[#141414] transition focus-within:ring-2 focus-within:ring-[#233353]/40 hover:bg-slate-100 md:hidden dark:text-slate-200 dark:hover:bg-[#0b2034]"
        title={picked?.name || (superAdmin ? "All Companies" : "All My Companies")}
      >
        <span className="sr-only">Company</span>
        <FiBriefcase size={18} aria-hidden />
        {picked && (
          <span aria-hidden className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#233353] ring-2 ring-white dark:bg-sky-400 dark:ring-[#051422]" />
        )}
        <select
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={pickedId}
          onChange={(e) => choose(e.target.value)}
        >
          {options}
        </select>
      </label>
    </>
  );
}
