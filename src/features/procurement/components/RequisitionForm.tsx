"use client";

/* The Pre-Requisition form (the design's "User Pre-Requisition" flow), for
 * a new request and for editing a draft or a sent-back one: who is asking,
 * by when, which company pays, the requisition type (with the project, or
 * what "Others" means), the products and the priority. No prices or delivery
 * address - procurement settles those on the purchase requisition. Send For
 * Approval goes to the reporting manager. */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiBox, FiCalendar, FiInfo, FiPlus, FiStar, FiTrash2 } from "react-icons/fi";

import { FormCard, FormSectionBlock } from "@/components/crm/FormCard";
import FormPageHeader, { CancelButton, DraftButton, SubmitButton } from "@/components/crm/FormPageHeader";
import { readActiveCompany } from "@/lib/activeCompany";
import { formatDate, toDateInput } from "@/lib/datetime";
import { useUIStore } from "@/lib/store/ui.store";

import {
  createRequisitionApi,
  getRequisitionMetaApi,
  updateRequisitionApi,
  type Requisition,
  type RequisitionMeta,
} from "../api/procurement.api";
import ProductInput from "./ProductInput";
import { CELL, Info, PriorityChips, QtyStepper } from "./RequestFields";
import { ErrorState, Loading, money } from "./shared";

type Line = {
  product_name: string;
  sku: string;
  category: string;
  specification: string;
  uom: string;
  quantity: string;
};

const blankLine = (): Line => ({ product_name: "", sku: "", category: "", specification: "", uom: "Nos", quantity: "" });

const LABEL = "mb-1.5 block";
const FIELD = "w-full rounded-lg border bg-white px-3 outline-none focus:border-[#233353] dark:bg-[#071929]";
/** S.No, product, specification, category, quantity, remove. */
const LINE_GRID = "md:grid-cols-[52px_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1fr)_128px_44px]";
/** A column heading, ruled off from the next as the design draws it. */
const LINE_HEAD = "border-r border-[#e4e4e4] px-2.5 py-3 last:border-r-0 dark:border-[#17304a]";
/** The three boxes of a line are one height, so they sit level. */
const LINE_BOX = `${CELL} h-11`;

export default function RequisitionForm({ existing }: { existing?: Requisition | null }) {
  const router = useRouter();
  const { addToast } = useUIStore();

  const [meta, setMeta] = useState<RequisitionMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [header, setHeader] = useState(() => ({
    required_by: toDateInput(existing?.required_by) || "",
    company_id: existing?.company_id || "",
    purchase_type: existing?.purchase_type || "",
    purchase_type_other: existing?.purchase_type_other || "",
    project_id: existing?.project_id ? String(existing.project_id) : "",
    department_id: existing?.department_id ? String(existing.department_id) : "",
    // "Urgent" is no longer offered; it was folded into High.
    priority: existing?.priority === "URGENT" ? "HIGH" : existing?.priority || "NORMAL",
  }));
  const [lines, setLines] = useState<Line[]>(() =>
    existing?.items?.length
      ? existing.items.map((item) => ({
          product_name: item.product_name,
          sku: item.sku || "",
          category: item.category || "",
          specification: item.specification || "",
          uom: item.uom || "Nos",
          quantity: String(item.quantity ?? ""),
        }))
      : [blankLine()],
  );
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const dateBox = useRef<HTMLInputElement>(null);

  const loadMeta = useCallback(() => {
    setMetaError(null);
    getRequisitionMetaApi()
      .then((answer) => {
        setMeta(answer);
        // The company picked at the top, or their only one.
        const picked = readActiveCompany(answer.me.id)?.id;
        const company =
          answer.companies.find((c) => c.id === picked)?.id ||
          (answer.companies.length === 1 ? answer.companies[0].id : "");
        setHeader((current) => ({
          ...current,
          company_id: current.company_id || company,
          department_id: answer.me.department_id ? String(answer.me.department_id) : current.department_id,
        }));
      })
      .catch(() => setMetaError("Could not load the form. Check your connection and try again."));
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const set = (key: keyof typeof header, value: string) => setHeader((c) => ({ ...c, [key]: value }));
  const setLine = (index: number, patch: Partial<Line>) =>
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  if (metaError) return <ErrorState text={metaError} onRetry={loadMeta} />;
  if (!meta) return <Loading text="Loading the form..." />;

  const today = toDateInput(new Date());
  const type = meta.pre_requisition_types.some((t) => t.value === header.purchase_type) ? header.purchase_type : "";
  const projects = meta.projects.filter((p) => !p.company_id || p.company_id === header.company_id);
  const project = projects.find((p) => String(p.id) === header.project_id);
  const totalQuantity = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);

  /* The quick checks, so a missing field is caught before the round trip.
     The server repeats every one of them. */
  const problem = (): string | null => {
    if (!header.required_by) return "Enter the required by date.";
    if (header.required_by < today) return "Required by date cannot be before today.";
    if (meta.companies.length && !header.company_id) return "Select the company cost.";
    if (!type) return "Select the requisition type.";
    if (type === "PROJECT" && !project) return "Select the project.";
    if (type === "OTHER" && !header.purchase_type_other.trim()) return "Please specify the requisition type.";
    if (meta.departments.length && !header.department_id) return "Select the department.";
    const used = lines.filter((line) => line.product_name.trim());
    if (!used.length) return "Add at least one product.";
    if (used.some((line) => !(Number(line.quantity) > 0))) return "Every product needs a quantity.";
    return null;
  };

  const save = async (submit: boolean) => {
    // A draft may be saved half-filled; sending needs everything.
    const issue = submit ? problem() : null;
    if (issue) return addToast(issue, "error");
    const body = {
      required_by: header.required_by,
      company_id: header.company_id || null,
      purchase_type: type,
      purchase_type_other: type === "OTHER" ? header.purchase_type_other.trim() : "",
      project_id: type === "PROJECT" && project ? project.id : null,
      department_id: header.department_id ? Number(header.department_id) : null,
      priority: header.priority,
      // Kept as they were: older drafts may carry them.
      purpose: existing?.purpose || "",
      remarks: existing?.remarks || "",
      special_requirements: existing?.special_requirements || "",
      attachments: existing?.attachments || [],
      items: lines
        .filter((line) => line.product_name.trim() || line.quantity)
        .map((line) => ({ ...line, quantity: line.quantity === "" ? null : Number(line.quantity) })),
      submit,
    };

    setSaving(submit ? "submit" : "draft");
    try {
      const answer = existing ? await updateRequisitionApi(existing.id, body) : await createRequisitionApi(body);
      addToast(answer.message || "Saved.", "success");
      router.push(`/procurement/requisitions/${answer.data.id}`);
    } catch {
      /* The server's reason is shown by the API client; the form keeps
         everything typed so it can be corrected and sent again. */
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-5 pb-8">
      <FormPageHeader
        title="Pre-Requisition Form"
        parentLabel="Create Pre-Requisition"
        currentLabel={existing ? existing.pr_number : "New"}
        badge={existing?.status === "RETURNED" ? "Rejected" : "Draft"}
        actions={
          <>
            <CancelButton onClick={() => router.push(existing ? `/procurement/requisitions/${existing.id}` : "/procurement/requisitions")} />
            <DraftButton onClick={() => save(false)} disabled={saving !== null}>
              {saving === "draft" ? "Saving..." : "Save as Draft"}
            </DraftButton>
            <SubmitButton withIcon onClick={() => save(true)} disabled={saving !== null}>
              {saving === "submit" ? "Sending..." : "Send For Approval"}
            </SubmitButton>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <FormCard>
          <FormSectionBlock first icon={<FiInfo />} title="Requester Information">
            <div className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
              <dl className="space-y-3">
                <Info label="Procurement Request ID">{existing || meta.next_number ? `#${existing?.pr_number || meta.next_number}` : ""}</Info>
                <Info label="Employee ID">{existing?.employee_id || meta.me.employee_id}</Info>
                <Info label="Requester Name">{existing?.requester_name || meta.me.name}</Info>
              </dl>
              <dl className="space-y-3">
                <Info label="Raised Date">{formatDate(existing?.pr_date || new Date().toISOString())}</Info>
                <Info label="Location">{meta.me.location}</Info>
                <Info label="Department">
                  {meta.me.department_id || !meta.departments.length ? (
                    meta.me.department_name
                  ) : (
                    <select
                      aria-label="Department"
                      className={`${CELL} max-w-[220px]`}
                      value={header.department_id}
                      onChange={(e) => set("department_id", e.target.value)}
                    >
                      <option value="">Select department</option>
                      {meta.departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  )}
                </Info>
              </dl>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="pr-required">Required by Date *</label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    aria-label="Open the calendar"
                    onClick={() => (dateBox.current?.showPicker ? dateBox.current.showPicker() : dateBox.current?.focus())}
                    className="flex h-[39px] w-10 shrink-0 items-center justify-center rounded-lg border border-[#d1d1d1] bg-white text-[#474747] hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-300"
                  >
                    <FiCalendar size={15} />
                  </button>
                  <input
                    ref={dateBox}
                    id="pr-required"
                    type="date"
                    min={today}
                    className={`${FIELD} min-w-0 [&::-webkit-calendar-picker-indicator]:hidden`}
                    value={header.required_by}
                    onChange={(e) => set("required_by", e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL} htmlFor="pr-company">Company Cost *</label>
                <select
                  id="pr-company"
                  className={FIELD}
                  value={header.company_id}
                  onChange={(e) => setHeader((c) => ({ ...c, company_id: e.target.value, project_id: "" }))}
                >
                  <option value="">{meta.companies.length ? "Select here" : "No company on your profile"}</option>
                  {meta.companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor="pr-type">Requisition Type *</label>
                <select id="pr-type" className={FIELD} value={type} onChange={(e) => set("purchase_type", e.target.value)}>
                  <option value="">Select here</option>
                  {meta.pre_requisition_types.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              {type === "OTHER" && (
                /* Directly under Requisition Type, not beside it. */
                <div className="md:col-start-1">
                  <label className={LABEL} htmlFor="pr-type-other">Please Specify Requisition Type *</label>
                  <input
                    id="pr-type-other"
                    className={FIELD}
                    maxLength={150}
                    value={header.purchase_type_other}
                    onChange={(e) => set("purchase_type_other", e.target.value)}
                  />
                </div>
              )}
              {type === "PROJECT" && (
                <div className="pt-2 md:col-span-2">
                  <h4 className="border-b border-[#f3f3f3] pb-3 text-[15px] font-medium text-[#474747] dark:border-[#17304a] dark:text-white">
                    Project Information
                  </h4>
                  <div className="mt-4 grid grid-cols-1 items-start gap-x-8 gap-y-3 md:grid-cols-2">
                    <div>
                      <label className={LABEL} htmlFor="pr-project">Project ID *</label>
                      <select id="pr-project" className={FIELD} value={project ? header.project_id : ""} onChange={(e) => set("project_id", e.target.value)}>
                        <option value="">{projects.length ? "Select here" : "No projects set up for this company"}</option>
                        {/* The chosen one shows its number alone; its name stands beside it. */}
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {String(p.id) === header.project_id ? `#${p.project_code}` : `#${p.project_code} ${p.name}`}
                          </option>
                        ))}
                      </select>
                    </div>
                    <dl><Info label="Project Name">{project?.name}</Info></dl>
                    <dl><Info label="Created Date">{project?.created_at ? formatDate(project.created_at) : ""}</Info></dl>
                    <dl><Info label="Budget Allotted">{project?.budget != null ? money(project.budget) : ""}</Info></dl>
                  </div>
                </div>
              )}
            </div>
          </FormSectionBlock>

          <FormSectionBlock
            icon={<FiBox />}
            title="Products & Order Items"
            action={
              <button
                type="button"
                onClick={() => setLines((c) => [...c, blankLine()])}
                className="flex items-center gap-1.5 rounded-lg bg-[#243454] px-3 py-2 text-[12px] font-medium text-white hover:bg-[#18243a]"
              >
                <FiPlus size={12} /> Add Row
              </button>
            }
          >
            <div className="rounded-xl border border-[#e4e4e4] dark:border-[#17304a]">
              <div className={`hidden border-b border-[#e4e4e4] text-[12px] text-[#777777] md:grid dark:border-[#17304a] dark:text-slate-400 ${LINE_GRID}`} aria-hidden>
                <span className={LINE_HEAD}>S.No</span>
                <span className={LINE_HEAD}>Product</span>
                <span className={LINE_HEAD}>Specification</span>
                <span className={LINE_HEAD}>Category</span>
                <span className={`${LINE_HEAD} text-center`}>Required Qty</span>
                <span className={LINE_HEAD} />
              </div>
              <ol className="divide-y divide-[#f3f3f3] dark:divide-[#17304a]">
                {lines.map((line, index) => {
                  const n = index + 1;
                  return (
                    <li key={index} className={`grid grid-cols-1 items-center gap-2 px-3 py-3 md:gap-0 md:px-0 ${LINE_GRID}`}>
                      <span className="text-[12px] font-medium text-[#141414] md:text-center dark:text-white">
                        <span className="md:hidden">Item </span>{n}
                      </span>
                      <div className="min-w-0 md:px-2.5">
                        <ProductInput
                          label={`Product ${n}`}
                          className={LINE_BOX}
                          companyId={header.company_id}
                          value={line.product_name}
                          onType={(text) => setLine(index, { product_name: text, sku: "" })}
                          onPick={(product) =>
                            setLine(index, {
                              product_name: product.name,
                              sku: product.sku,
                              specification: product.specification || line.specification,
                              category: product.category || line.category,
                              uom: product.unit || line.uom,
                            })
                          }
                        />
                      </div>
                      <div className="min-w-0 md:px-2.5">
                        <textarea
                          aria-label={`Specification ${n}`}
                          rows={2}
                          className={`${LINE_BOX} block resize-none !py-1.5 leading-[15px]`}
                          placeholder={"Size, colour or\nconfiguration"}
                          value={line.specification}
                          onChange={(e) => setLine(index, { specification: e.target.value })}
                        />
                      </div>
                      <div className="min-w-0 md:px-2.5">
                        <input
                          aria-label={`Category ${n}`}
                          className={LINE_BOX}
                          placeholder="Category"
                          value={line.category}
                          onChange={(e) => setLine(index, { category: e.target.value })}
                        />
                      </div>
                      <div className="flex items-center justify-start gap-1 md:justify-center">
                        <span className="mr-1 text-[11px] text-[#777777] md:hidden">Required Qty</span>
                        <QtyStepper bare name={`item ${n}`} value={line.quantity} onChange={(quantity) => setLine(index, { quantity })} />
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove item ${n}`}
                        disabled={lines.length === 1}
                        onClick={() => setLines((c) => c.filter((_, i) => i !== index))}
                        className="justify-self-end rounded-md p-2 text-rose-500 hover:bg-rose-50 disabled:opacity-30 md:justify-self-center dark:hover:bg-rose-950/20"
                      >
                        <FiTrash2 size={14} />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
            <p className="mt-3 pr-6 text-right text-[12px] text-[#777777] dark:text-slate-400">
              Total Quantity: <span className="ml-2 font-semibold text-[#141414] dark:text-white">{totalQuantity}</span>
            </p>
          </FormSectionBlock>
        </FormCard>

        <FormCard className="xl:self-stretch">
          <FormSectionBlock first icon={<FiStar />} title="Priority">
            <PriorityChips options={meta.priorities} value={header.priority} onChange={(priority) => set("priority", priority)} />
          </FormSectionBlock>
        </FormCard>
      </div>
    </div>
  );
}
