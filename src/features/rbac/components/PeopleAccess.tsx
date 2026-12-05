"use client";

/**
 * People, Roles & Companies, on Roles & Access (super admin only).
 *
 * Who works in which company, and with which roles, set in one place beside
 * the role permissions. A person may hold several roles and gets every
 * permission of each (the server merges them). Their companies decide whose
 * records they see and which companies the switcher at the top right offers
 * them. Saved through the same endpoint Users uses (warehouse access is
 * kept, except for a company taken away).
 */

import { useCallback, useEffect, useState } from "react";
import { CgSpinner } from "react-icons/cg";
import { FiSave, FiSearch, FiUsers } from "react-icons/fi";

import Card from "@/components/ui/Card";
import SearchableMultiSelect from "@/components/ui/SearchableMultiSelect";
import Pagination from "@/components/crm/Pagination";
import type { Role } from "@/features/rbac/api/rbac.api";
import { User, getUsersApi, updateUserRoleApi } from "@/features/users/api/users.api";
import api from "@/lib/axios";
import { useUIStore } from "@/lib/store/ui.store";

const PAGE_SIZE = 10;

/** A person's unsaved roles and companies. */
type Edit = { roles: string[]; companies: string[] };

const savedRoles = (person: User) => person.role_ids || (person.role_id ? [person.role_id] : []);
const sameSet = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

const errorOf = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

export default function PeopleAccess({ roles }: { roles: Role[] }) {
  const { addToast } = useUIStore();
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<User[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  /* Unsaved choices per person: their role and companies. */
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    api
      .get("/api/v1/profile/companies")
      .then((res) => setCompanies(res.data?.data || []))
      .catch((err) => setError(errorOf(err, "Could not load the companies.")));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const answer = await getUsersApi(page, PAGE_SIZE, { search: query || undefined });
      setPeople(answer.data);
      setTotal(answer.total);
    } catch (err) {
      setError(errorOf(err, "Could not load the people."));
    }
  }, [page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const current = (person: User): Edit =>
    edits[person.id] || { roles: savedRoles(person), companies: person.company_ids || [] };

  /* Only an edit that differs from what is saved can be saved. */
  const changed = (person: User) => {
    const e = edits[person.id];
    if (!e) return false;
    return !sameSet(e.roles, savedRoles(person)) || !sameSet(e.companies, person.company_ids || []);
  };

  const save = async (person: User) => {
    const e = current(person);
    if (e.roles.length === 0) return addToast(`Give ${person.first_name} at least one role.`, "error");
    setSaving(person.id);
    try {
      await updateUserRoleApi(person.id, e.roles, e.companies);
      addToast(`${person.first_name} ${person.last_name}: roles and companies saved.`, "success");
      setEdits((all) => {
        const next = { ...all };
        delete next[person.id];
        return next;
      });
      await load();
    } catch (err) {
      addToast(errorOf(err, "Could not save the roles and companies."), "error");
    } finally {
      setSaving(null);
    }
  };

  const roleOptions = roles.map((r) => ({ id: r.id, name: r.name }));

  const setFor = (person: User, patch: Partial<Edit>) =>
    setEdits((all) => ({ ...all, [person.id]: { ...current(person), ...patch } }));

  return (
    <Card
      title={
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-800 dark:text-white">
          <FiUsers className="text-lg text-[#233353] dark:text-sky-400" />
          <span>People, Roles &amp; Companies</span>
        </h3>
      }
    >
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
        A person&apos;s roles decide what they can do; with several roles they get every permission of each. Their
        companies decide whose leads, opportunities, proposals and sales orders they see, and which companies the
        switcher at the top right offers them.
      </p>
      <label className="relative mb-3 block">
        <span className="sr-only">Search people</span>
        <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or email"
          className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
        />
      </label>

      {error ? (
        <p role="alert" className="text-[12px] text-rose-600">{error}</p>
      ) : !people ? (
        <p className="flex items-center gap-2 text-[12px] text-slate-500"><CgSpinner className="animate-spin" /> Loading people...</p>
      ) : people.length === 0 ? (
        <p className="text-[12px] text-slate-500">{query ? "Nobody matches." : "No people yet."}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-[#17304a]">
          {people.map((person) => {
            const e = current(person);
            const dirty = changed(person);
            return (
              /* relative: keeps the screen-reader labels inside the row.
                 Without it they were placed against the page and stretched
                 it into a long blank scroll. */
              <li
                key={person.id}
                className={`relative -mx-2 flex flex-col gap-2 rounded-lg px-2 py-3 xl:flex-row xl:items-start xl:gap-4 ${
                  dirty ? "bg-amber-50/60 dark:bg-amber-500/5" : ""
                }`}
              >
                <div className="min-w-0 xl:w-56 xl:pt-2">
                  <p className="truncate text-[13px] font-semibold text-slate-800 dark:text-white">
                    {person.first_name} {person.last_name}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">{person.email}</p>
                </div>
                <div className="w-full sm:max-w-sm xl:w-64 xl:shrink-0">
                  <SearchableMultiSelect
                    ariaLabel={`Roles of ${person.first_name}`}
                    placeholder="Choose roles"
                    options={roleOptions}
                    selectedIds={e.roles}
                    onChange={(ids) => setFor(person, { roles: ids })}
                  />
                </div>
                <fieldset className="relative flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1 xl:pt-2">
                  <legend className="sr-only">Companies of {person.first_name}</legend>
                  {companies.map((c) => (
                    <label key={c.id} className="flex items-center gap-1.5 text-[12px] text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={e.companies.includes(c.id)}
                        onChange={(ev) =>
                          setFor(person, {
                            companies: ev.target.checked ? [...e.companies, c.id] : e.companies.filter((x) => x !== c.id),
                          })
                        }
                        className="accent-[#233353]"
                      />
                      {c.name}
                    </label>
                  ))}
                  {e.companies.length === 0 && (
                    <p className="w-full text-[11px] text-amber-700 dark:text-amber-400">
                      No company yet: they see no company&apos;s records and the switcher has nothing to offer.
                    </p>
                  )}
                </fieldset>
                <button
                  type="button"
                  disabled={!dirty || saving === person.id}
                  onClick={() => save(person)}
                  className="flex h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg bg-[#243454] px-3 text-[12px] font-semibold text-white hover:bg-[#18243a] disabled:opacity-40"
                >
                  {saving === person.id ? <CgSpinner className="animate-spin" size={13} /> : <FiSave size={13} />} Save
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-2 border-t border-slate-100 pt-2 dark:border-[#17304a]">
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          totalItems={total}
          totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          onPageChange={setPage}
          noun="people"
        />
      </div>
    </Card>
  );
}
