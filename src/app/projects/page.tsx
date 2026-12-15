"use client";

/**
 * Projects master, under Masters: what a "Project" requisition is charged
 * to, with the budget set aside for it. Opening it needs project.read and
 * changes need project.manage (their own ticks on Roles & Access), which the
 * server checks; a project in use
 * cannot be deleted - switch it off instead.
 */

import { useCallback, useEffect, useState } from "react";
import { FiEdit2, FiPlus, FiTrash2 } from "react-icons/fi";

import { ListPage, ListToolbar, PrimaryAction } from "@/components/crm/ListPageShell";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import PageHeader from "@/components/ui/PageHeader";
import Table from "@/components/ui/Table";
import { hasPermission } from "@/features/auth/utils/permissions";
import {
  deleteProjectApi,
  errorDetail,
  getProjectsApi,
  saveProjectApi,
  type Project,
} from "@/features/procurement/api/procurement.api";
import { ErrorState, INPUT, LABEL, money } from "@/features/procurement/components/shared";
import api from "@/lib/axios";
import { formatDate } from "@/lib/datetime";
import { useUIStore } from "@/lib/store/ui.store";

export default function ProjectsPage() {
  const { addToast } = useUIStore();
  const canManage = hasPermission("project.manage");

  const [rows, setRows] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<Project | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: "", company_id: "", budget: "", is_active: true });
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Project | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await getProjectsApi());
    } catch (failure) {
      setError(errorDetail(failure, "Could not load projects."));
    }
  }, []);

  useEffect(() => {
    load();
    api
      .get("/api/v1/profile/companies")
      .then((res) => setCompanies(res.data?.data || []))
      .catch(() => addToast("Could not load your companies.", "error"));
  }, [load, addToast]);

  const openForm = (project: Project | null) => {
    setEditing(project);
    setForm({
      name: project?.name || "",
      company_id: project?.company_id || (companies.length === 1 ? companies[0].id : ""),
      budget: project?.budget != null ? String(project.budget) : "",
      is_active: project?.is_active ?? true,
    });
    setShowForm(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) return addToast("A project needs a name.", "warning");
    setSaving(true);
    try {
      await saveProjectApi(
        { ...form, company_id: form.company_id || null, budget: form.budget === "" ? null : Number(form.budget) },
        editing?.id,
      );
      addToast(editing ? "Project updated." : "Project added.", "success");
      setShowForm(false);
      load();
    } catch {
      /* the server's reason is shown by the API client */
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    setSaving(true);
    try {
      await deleteProjectApi(toDelete.id);
      addToast("Project removed.", "success");
      setToDelete(null);
      load();
    } catch {
      /* the server says why (requisitions use it) */
    } finally {
      setSaving(false);
    }
  };

  const term = search.trim().toLowerCase();
  const shown = (rows || []).filter((p) =>
    [p.name, p.project_code, p.company_name].filter(Boolean).some((f) => String(f).toLowerCase().includes(term)),
  );

  return (
    <ListPage>
      <PageHeader title="Projects Master" description="Projects a requisition can be charged to, and the budget set aside for each." />
      <ListToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search projects"
        trailing={canManage ? <PrimaryAction onClick={() => openForm(null)} icon={<FiPlus size={14} />}>Add Project</PrimaryAction> : undefined}
      />

      {error ? (
        <ErrorState text={error} onRetry={load} />
      ) : (
        <Table headers={["Project ID", "Project Name", "Company", "Budget", "Created", "Status", "Actions"]} loading={rows === null}>
          {rows !== null && shown.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-5 py-10 text-center text-[13px] text-[#777777]">
                {term ? "No projects match." : "No projects yet. Add one so Project requisitions can be raised."}
              </td>
            </tr>
          ) : (
            shown.map((p) => (
              <tr key={p.id} className="transition-all duration-150 hover:bg-slate-50/50 dark:hover:bg-[#071929]/20">
                <td className="px-5 py-4 font-mono text-xs text-slate-500">#{p.project_code}</td>
                <td className="px-5 py-4 text-sm font-bold text-slate-800 dark:text-white">{p.name}</td>
                <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300">{p.company_name || "Any company"}</td>
                <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300">{p.budget != null ? money(p.budget) : "-"}</td>
                <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300">{p.created_at ? formatDate(p.created_at) : "-"}</td>
                <td className="px-5 py-4 text-sm">{p.is_active ? <span className="text-emerald-600">Active</span> : <span className="text-slate-400">Inactive</span>}</td>
                <td className="px-5 py-4 text-right">
                  {canManage && (
                    <div className="flex justify-end gap-1.5">
                      <button type="button" onClick={() => openForm(p)} aria-label={`Edit ${p.name}`} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#233353] dark:hover:bg-[#0d2336]">
                        <FiEdit2 className="text-sm" />
                      </button>
                      <button type="button" onClick={() => setToDelete(p)} aria-label={`Delete ${p.name}`} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-[#0d2336]">
                        <FiTrash2 className="text-sm" />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))
          )}
        </Table>
      )}

      <Modal isOpen={showForm} onClose={() => setShowForm(false)} title={editing ? "Edit Project" : "Add Project"}>
        <form onSubmit={save} className="space-y-4">
          <Input label="Project Name *" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div>
            <label className={LABEL} htmlFor="project-company">Company</label>
            <select id="project-company" className={INPUT} value={form.company_id} onChange={(e) => setForm({ ...form, company_id: e.target.value })}>
              <option value="">Any company</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <Input label="Budget Allotted (₹)" type="number" min="0" step="any" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} />
          <label className="flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-200">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} className="h-4 w-4 accent-[#233353]" />
            Active
          </label>
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3 dark:border-[#0d2336]">
            <Button variant="outline" type="button" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? "Save Changes" : "Save Project"}</Button>
          </div>
        </form>
      </Modal>

      {toDelete && (
        <Modal isOpen onClose={() => setToDelete(null)} title="Delete Project">
          <div className="space-y-4">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Remove <span className="font-bold text-slate-800 dark:text-white">{toDelete.name}</span>? This is permanent, and refused while requisitions use it. Switch it off instead.
            </p>
            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3 dark:border-[#0d2336]">
              <Button variant="outline" onClick={() => setToDelete(null)}>Cancel</Button>
              <Button variant="danger" onClick={remove} loading={saving}>Delete Project</Button>
            </div>
          </div>
        </Modal>
      )}
    </ListPage>
  );
}
