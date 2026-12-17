"use client";

/* The "Purchase Requisition Form": procurement's own purchase, with no
 * pre-requisition behind it - for a new one, a draft, or a rejected one being
 * resubmitted.
 * Quantities, tax, estimated prices and where it all goes; the approval
 * follows the amount. The server repeats every check. */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiBox, FiCheckCircle, FiInfo, FiMapPin, FiPlus, FiStar, FiTrash2 } from "react-icons/fi";

import { FormCard, FormSectionBlock } from "@/components/crm/FormCard";
import FormPageHeader, { CancelButton, DraftButton, SubmitButton } from "@/components/crm/FormPageHeader";
import Modal from "@/components/ui/Modal";
import { readActiveCompany } from "@/lib/activeCompany";
import { formatDate, toDateInput } from "@/lib/datetime";
import { useUIStore } from "@/lib/store/ui.store";

import {
  getRequisitionMetaApi,
  savePurchaseRequisitionApi,
  type Requisition,
  type RequisitionMeta,
  type SalesOrderOption,
} from "../api/procurement.api";
import { BudgetCheck, PrSummary, REMARK_BOX } from "./PreRequisitionParts";
import ProductInput from "./ProductInput";
import {
  CELL,
  DateBox,
  DeliveryAddressFields,
  Info,
  LINE_BOX,
  LINE_HEAD,
  PriorityChips,
  RequisitionTypeFields,
  QtyStepper,
  TaxBox,
  deliveryBody,
  deliveryIssue,
  deliveryOf,
  shareDelivery,
  type Delivery,
} from "./RequestFields";
import SalesOrderFields from "./SalesOrderFields";
import { ErrorState, Loading, money } from "./shared";

type Line = {
  /** Stays with the row while others are added or removed. */
  key: number;
  product_name: string;
  sku: string;
  category: string;
  specification: string;
  uom: string;
  quantity: string;
  tax_percent: string;
  est_unit_price: string;
  delivery: Delivery;
};

const LABEL = "mb-1.5 block";
const FIELD = "w-full rounded-lg border bg-white px-3 outline-none focus:border-[#233353] dark:bg-[#071929]";
/** S.No, product, specification, category, quantity, tax, price, remove. */
const LINE_GRID = "xl:grid-cols-[48px_minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1fr)_116px_88px_108px_44px]";

const blankLine = (key: number): Line => ({
  key,
  product_name: "",
  sku: "",
  category: "",
  specification: "",
  uom: "Nos",
  quantity: "",
  tax_percent: "18",
  est_unit_price: "",
  delivery: deliveryOf(null),
});

const amountOf = (line: Line) =>
  (Number(line.quantity) || 0) * (Number(line.est_unit_price) || 0) * (1 + (Number(line.tax_percent) || 0) / 100);

const numberOrNull = (value: string) => (value === "" ? null : Number(value));

export default function PurchaseRequisitionForm({
  existing,
  onSaved,
}: {
  existing?: Requisition | null;
  /** A saved draft stays on the page: hand it the new record. */
  onSaved?: (next: Requisition) => void;
}) {
  const router = useRouter();
  const { addToast } = useUIStore();

  const [meta, setMeta] = useState<RequisitionMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [header, setHeader] = useState(() => ({
    required_by: toDateInput(existing?.required_by) || "",
    company_id: existing?.company_id || "",
    purchase_type: existing?.purchase_type || "",
    purchase_type_other: existing?.purchase_type_other || "",
    sales_order_id: existing?.sales_order_id ? String(existing.sales_order_id) : "",
    customer_name: existing?.customer_name || "",
    project_id: existing?.project_id ? String(existing.project_id) : "",
    department_id: existing?.department_id ? String(existing.department_id) : "",
    priority: existing?.priority === "URGENT" ? "HIGH" : existing?.priority || "NORMAL",
  }));
  const nextKey = useRef(existing?.items?.length || 1);
  const [lines, setLines] = useState<Line[]>(() =>
    existing?.items?.length
      ? shareDelivery(
          existing.items.map((item, i) => ({
            key: i,
            product_name: item.product_name,
            sku: item.sku || "",
            category: item.category || "",
            specification: item.specification || "",
            uom: item.uom || "Nos",
            quantity: item.quantity ? String(item.quantity) : "",
            tax_percent: item.tax_percent != null ? String(item.tax_percent) : "",
            est_unit_price: item.est_unit_price != null ? String(item.est_unit_price) : "",
            delivery: deliveryOf(item),
          })),
        )
      : [blankLine(0)],
  );
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [sent, setSent] = useState<Requisition | null>(null);

  const loadMeta = useCallback(() => {
    setMetaError(null);
    getRequisitionMetaApi()
      .then((answer) => {
        setMeta(answer);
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
  const setLine = (key: number, patch: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  /* A new line goes where the others go. */
  const addLine = () => setLines((current) => [...current, { ...blankLine(nextKey.current++), delivery: current[0].delivery }]);
  const setDelivery = (delivery: Delivery) => setLines((current) => current.map((line) => ({ ...line, delivery })));

  /* An order's products become the lines, unpriced. */
  const pickOrder = (order: SalesOrderOption) => {
    setHeader((c) => ({ ...c, sales_order_id: String(order.id), customer_name: order.customer_name }));
    if (!order.lines.length) return;
    setLines((current) =>
      order.lines.map((line) => ({
        ...blankLine(nextKey.current++),
        delivery: current[0].delivery,
        product_name: line.product_name,
        sku: line.sku || "",
        specification: line.specification || "",
        uom: line.uom || "Nos",
        quantity: line.quantity ? String(line.quantity) : "",
      })),
    );
  };

  if (metaError) return <ErrorState text={metaError} onRetry={loadMeta} />;
  if (!meta) return <Loading text="Loading the form..." />;

  const today = toDateInput(new Date());
  const type = header.purchase_type;
  /* The same types as a pre-requisition. A draft saved earlier under another
     type still shows it. */
  const offered = meta.pre_requisition_types;
  const types = offered.some((t) => t.value === existing?.purchase_type)
    ? offered
    : [...offered, ...meta.purchase_types.filter((t) => t.value === existing?.purchase_type)];
  const projects = meta.projects.filter((p) => !p.company_id || p.company_id === header.company_id);
  const project = projects.find((p) => String(p.id) === header.project_id);
  const stores = meta.warehouses.filter((w) => w.company_id === header.company_id);
  const used = lines.filter((line) => line.product_name.trim() || line.quantity || line.est_unit_price);
  const total = lines.reduce((sum, line) => sum + amountOf(line), 0);
  const totalQuantity = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const budget =
    type === "PROJECT" && project?.budget != null
      ? {
          allotted: project.budget,
          used_by_others: project.used || 0,
          this_purchase: total,
          left: project.budget - (project.used || 0) - total,
        }
      : null;

  const problem = (): string | null => {
    if (!header.required_by) return "Enter the required by date.";
    if (header.required_by < today && !existing) return "Required by date cannot be before today.";
    if (meta.companies.length && !header.company_id) return "Select the company cost.";
    if (!type) return "Select the requisition type.";
    if (type === "OTHER" && !header.purchase_type_other.trim()) return "Specify the requisition type.";
    if (type === "SALES_ORDER" && !header.sales_order_id) return "Pick the sales order.";
    if (type === "PROJECT" && !project) return "Select the project.";
    if (meta.departments.length && !header.department_id) return "Select the department.";
    if (!used.length) return "Add at least one product.";
    for (const line of used) {
      const name = line.product_name.trim();
      if (!name) return "Every line needs a product.";
      if (!(Number(line.quantity) > 0)) return `${name}: enter the quantity.`;
      if (!(Number(line.est_unit_price) > 0)) return `${name}: enter the estimated unit price.`;
    }
    return deliveryIssue(used.map((line) => ({ name: line.product_name.trim(), delivery: line.delivery })));
  };

  const save = async (submit: boolean) => {
    const issue = submit ? problem() : null;
    if (issue) return addToast(issue, "error");
    setSaving(submit ? "submit" : "draft");
    try {
      const answer = await savePurchaseRequisitionApi(
        {
          required_by: header.required_by,
          company_id: header.company_id || null,
          purchase_type: type,
          purchase_type_other: header.purchase_type_other,
          sales_order_id: type === "SALES_ORDER" && header.sales_order_id ? Number(header.sales_order_id) : null,
          customer_name: header.customer_name,
          project_id: type === "PROJECT" && project ? project.id : null,
          department_id: header.department_id ? Number(header.department_id) : null,
          priority: header.priority,
          remarks: remarks.trim() || null,
          items: used.map((line) => ({
            product_name: line.product_name,
            sku: line.sku,
            category: line.category,
            specification: line.specification,
            uom: line.uom,
            quantity: numberOrNull(line.quantity),
            tax_percent: numberOrNull(line.tax_percent),
            est_unit_price: numberOrNull(line.est_unit_price),
            ...deliveryBody(line.delivery),
          })),
          submit,
        },
        existing?.id,
      );
      setRemarks("");
      if (submit) return setSent(answer.data);
      addToast(answer.message || "Saved.", "success");
      if (existing) onSaved?.(answer.data);
      else router.push(`/procurement/requisitions/${answer.data.id}/purchase`);
    } catch {
      /* The server's reason is shown by the API client; the form keeps
         everything typed so it can be corrected and sent again. */
    } finally {
      setSaving(null);
    }
  };

  /* An existing draft is already at its own address: hand the page the sent
     record so it turns into the summary. */
  const view = () => {
    if (!sent) return;
    if (existing && onSaved) onSaved(sent);
    else router.push(`/procurement/requisitions/${sent.id}/purchase`);
  };

  const departmentChoice =
    meta.me.department_id || !meta.departments.length ? (
      meta.me.department_name
    ) : (
      <select aria-label="Department" className={`${CELL} max-w-[220px]`} value={header.department_id} onChange={(e) => set("department_id", e.target.value)}>
        <option value="">Select department</option>
        {meta.departments.map((d) => (
          <option key={d.id} value={d.id}>{d.name}</option>
        ))}
      </select>
    );

  return (
    <div className="space-y-5 pb-8">
      <FormPageHeader
        title="Purchase Requisition Form"
        parentLabel="Purchase Requisition"
        currentLabel={existing ? `#${existing.pr_number}` : "New"}
        badge={existing?.purchase_status === "RETURNED" ? "Rejected" : "Draft"}
        actions={
          <>
            <CancelButton onClick={() => router.push("/procurement/purchase-requisitions")} />
            <DraftButton onClick={() => save(false)} disabled={saving !== null}>
              {saving === "draft" ? "Saving..." : "Save as Draft"}
            </DraftButton>
            <SubmitButton withIcon onClick={() => save(true)} disabled={saving !== null}>
              {saving === "submit" ? "Sending..." : "Send For Approval"}
            </SubmitButton>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <FormCard>
          <FormSectionBlock first icon={<FiInfo />} title="Requester Information">
            <div className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
              <dl className="space-y-3">
                <Info label="Purchase Requisition ID">{existing ? `#${existing.pr_number}` : "Given on saving"}</Info>
                <Info label="Employee ID">{existing?.employee_id || meta.me.employee_id}</Info>
                <Info label="Created by">{existing?.purchase_raised_name || meta.me.name}</Info>
              </dl>
              <dl className="space-y-3">
                <Info label="Raised Date">{formatDate(existing?.pr_date || new Date().toISOString())}</Info>
                <Info label="Location">{meta.me.location}</Info>
                <Info label="Department">{departmentChoice}</Info>
              </dl>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="prq-required">Required by Date *</label>
                <DateBox id="prq-required" min={today} className={FIELD} value={header.required_by} onChange={(value) => set("required_by", value)} />
              </div>
              <div>
                <label className={LABEL} htmlFor="prq-company">Company Cost *</label>
                <select
                  id="prq-company"
                  className={FIELD}
                  value={header.company_id}
                  /* The project and the warehouses belong to the company. */
                  onChange={(e) => {
                    setHeader((c) => ({ ...c, company_id: e.target.value, project_id: "" }));
                    setLines((c) => c.map((line) => ({ ...line, delivery: deliveryOf(null) })));
                  }}
                >
                  <option value="">{meta.companies.length ? "Select here" : "No company on your profile"}</option>
                  {meta.companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <RequisitionTypeFields
                idPrefix="prq"
                types={types}
                value={type}
                other={header.purchase_type_other}
                onChange={(value) => set("purchase_type", value)}
                onOtherChange={(value) => set("purchase_type_other", value)}
                fieldClass={FIELD}
                labelClass={LABEL}
              />
              {type === "SALES_ORDER" && (
                <SalesOrderFields
                  idPrefix="prq"
                  value={header.sales_order_id}
                  customer={header.customer_name}
                  current={existing?.sales_order_id ? { id: existing.sales_order_id, number: existing.sales_order_number } : null}
                  onPick={pickOrder}
                  onCustomer={(name) => setHeader((c) => ({ ...c, customer_name: name, sales_order_id: "" }))}
                  fieldClass={FIELD}
                  labelClass={LABEL}
                />
              )}
              {type === "PROJECT" && (
                <>
                  <div>
                    <label className={LABEL} htmlFor="prq-project">Select Project *</label>
                    <select id="prq-project" className={FIELD} value={project ? header.project_id : ""} onChange={(e) => set("project_id", e.target.value)}>
                      <option value="">{projects.length ? "Select project" : "No projects set up for this company"}</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>#{p.project_code} {p.name}</option>
                      ))}
                    </select>
                  </div>
                  <dl className="space-y-2 self-end">
                    <Info label="Created Date">{project?.created_at ? formatDate(project.created_at) : ""}</Info>
                    <Info label="Budget Allotted">{project?.budget != null ? money(project.budget) : ""}</Info>
                  </dl>
                </>
              )}
            </div>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiMapPin />} title="Delivery Address">
            <div className="mt-4">
              <DeliveryAddressFields lines={lines.map((line) => line.delivery)} stores={stores} companyChosen={Boolean(header.company_id)} onChange={setDelivery} />
            </div>
          </FormSectionBlock>

          <FormSectionBlock
            icon={<FiBox />}
            title="Products & Order Items"
            action={
              <button type="button" onClick={addLine} className="flex items-center gap-1.5 rounded-lg bg-[#243454] px-3 py-2 text-[12px] font-medium text-white hover:bg-[#18243a]">
                <FiPlus size={12} /> Add Row
              </button>
            }
          >
            <div className="rounded-xl border border-[#e4e4e4] dark:border-[#17304a]">
              <div className={`hidden border-b border-[#e4e4e4] text-[12px] text-[#777777] xl:grid dark:border-[#17304a] dark:text-slate-400 ${LINE_GRID}`} aria-hidden>
                <span className={`${LINE_HEAD} text-center`}>S.No</span>
                <span className={LINE_HEAD}>Product</span>
                <span className={LINE_HEAD}>Specification</span>
                <span className={LINE_HEAD}>Category</span>
                <span className={`${LINE_HEAD} text-center`}>Qty</span>
                <span className={LINE_HEAD}>Tax</span>
                <span className={LINE_HEAD}>EST. Unit Price</span>
                <span className={LINE_HEAD} />
              </div>
              <ol className="max-xl:divide-y max-xl:divide-[#f3f3f3] xl:py-1.5 dark:max-xl:divide-[#17304a]">
                {lines.map((line, index) => {
                  const n = index + 1;
                  const name = line.product_name.trim() || `item ${n}`;
                  const cell = "col-span-2 min-w-0 xl:col-span-1 xl:px-2.5";
                  const label = "mb-1 block text-[11px] text-[#777777] xl:sr-only";
                  return (
                    <li key={line.key} className={`grid grid-cols-2 items-center gap-2 px-3 py-3 xl:gap-0 xl:px-0 xl:py-1.5 ${LINE_GRID}`}>
                      <span className="col-span-2 text-[12px] font-medium text-[#141414] xl:col-span-1 xl:text-center dark:text-white">
                        <span className="xl:hidden">Item </span>{n}
                      </span>
                      <div className={cell}>
                        <ProductInput
                          label={`Product ${n}`}
                          className={LINE_BOX}
                          companyId={header.company_id}
                          value={line.product_name}
                          onType={(text) => setLine(line.key, { product_name: text, sku: "" })}
                          onPick={(product) =>
                            setLine(line.key, {
                              product_name: product.name,
                              sku: product.sku,
                              specification: product.specification || line.specification,
                              category: product.category || line.category,
                              uom: product.unit || line.uom,
                            })
                          }
                        />
                      </div>
                      <div className={cell}>
                        <textarea aria-label={`Specification ${n}`} rows={2} className={`${LINE_BOX} block resize-none !py-1.5 leading-[15px]`} placeholder={"Size, colour or\nconfiguration"} value={line.specification} onChange={(e) => setLine(line.key, { specification: e.target.value })} />
                      </div>
                      <div className={cell}>
                        <input aria-label={`Category ${n}`} className={LINE_BOX} placeholder="Category" value={line.category} onChange={(e) => setLine(line.key, { category: e.target.value })} />
                      </div>
                      <div className="col-span-2 flex items-center gap-2 xl:col-span-1 xl:justify-center">
                        <span className="text-[11px] text-[#777777] xl:hidden">Qty</span>
                        <QtyStepper bare name={name} value={line.quantity} onChange={(quantity) => setLine(line.key, { quantity })} />
                      </div>
                      <label className="block min-w-0 xl:px-2.5">
                        <span className={label}>Tax %<span className="sr-only"> of {name}</span></span>
                        <TaxBox value={line.tax_percent} onChange={(tax_percent) => setLine(line.key, { tax_percent })} />
                      </label>
                      <label className="block min-w-0 xl:px-2.5">
                        <span className={label}>Est. unit price<span className="sr-only"> of {name}</span></span>
                        <input className={LINE_BOX} type="number" min="0" step="any" placeholder="-" value={line.est_unit_price} onChange={(e) => setLine(line.key, { est_unit_price: e.target.value })} />
                      </label>
                      <button
                        type="button"
                        aria-label={`Remove item ${n}`}
                        disabled={lines.length === 1}
                        onClick={() => setLines((c) => c.filter((row) => row.key !== line.key))}
                        className="col-span-2 justify-self-end rounded-md p-2 text-rose-500 hover:bg-rose-50 disabled:opacity-30 xl:col-span-1 xl:justify-self-center dark:hover:bg-rose-950/20"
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

        <FormCard className="lg:self-stretch">
          <FormSectionBlock first icon={<FiStar />} title="Priority">
            <PriorityChips options={meta.priorities} value={header.priority} onChange={(priority) => set("priority", priority)} />
            <div className="mt-6 space-y-6">
              <PrSummary
                total={total}
                rows={used.map((line) => ({ key: line.key, name: line.product_name, detail: line.specification, quantity: line.quantity, amount: amountOf(line) }))}
              />
              {budget && <BudgetCheck budget={budget} />}
              <div>
                <label className="mb-1.5 block text-[12px] text-[#777777] dark:text-slate-400" htmlFor="prq-remarks">Remarks</label>
                <textarea id="prq-remarks" rows={3} maxLength={2000} className={REMARK_BOX} placeholder="Hardware requirements or customisation requests" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              </div>
            </div>
          </FormSectionBlock>
        </FormCard>
      </div>

      <Modal isOpen={sent !== null} onClose={view} title="">
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <FiCheckCircle size={72} className="text-emerald-500" aria-hidden />
          <p className="text-[17px] font-semibold text-[#233353] dark:text-white">Successfully Submitted</p>
          <p className="text-[13px] text-[#777777]">Purchase Request has been sent for approval</p>
          <div className="mt-3 flex w-full flex-col gap-2 sm:flex-row">
            <button type="button" onClick={view} className="h-10 flex-1 rounded-lg border border-slate-200 text-[13px] font-medium dark:border-[#17304a]">
              View Purchase Requisition
            </button>
            <button type="button" onClick={() => router.push("/procurement/purchase-requisitions")} className="h-10 flex-1 rounded-lg bg-[#243454] text-[13px] font-medium text-white hover:bg-[#18243a]">
              Back to the List
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
