"use client";

/* New Purchase Order, filled in like a New Sales Order: who it is for and
 * from, the products and their prices, the payment schedule, the addresses
 * and the terms. The server works out every figure again, builds the
 * instalments, and records the requisition and quotation behind the PO, so
 * approvals by amount, payments and Stock In run as for any other PO.
 * Needs purchase_order.manage and procurement.manage; the server checks. */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiBox, FiCreditCard, FiFileText, FiMapPin, FiPlus, FiTrash2, FiTruck, FiUser } from "react-icons/fi";

import { FormCard, FormSectionBlock } from "@/components/crm/FormCard";
import FormPageHeader, { CancelButton, DraftButton, SubmitButton } from "@/components/crm/FormPageHeader";
import SearchableSelect from "@/components/ui/SearchableSelect";
import { toDateInput } from "@/lib/datetime";
import { useUIStore } from "@/lib/store/ui.store";

import {
  createDirectPurchaseOrderApi,
  getProcurementMetaApi,
  getPurchaseOrderCatalogueApi,
  getPurchaseOrderFormMetaApi,
  getPurchaseOrderRequisitionPrefillApi,
  getPurchaseOrderRequisitionsApi,
  getRequisitionMetaApi,
  getVendorApi,
  purchaseOrderActionApi,
  vendorOptionsApi,
  type CatalogueItem,
  type ProcurementMeta,
  type PurchaseOrderFormMeta,
  type QuotedLine,
  type RequisitionMeta,
  type RequisitionOption,
  type RequisitionPrefill,
  type Vendor,
} from "../api/procurement.api";
import PaymentTermsFields, { EMPTY_TERMS, previewInstalments, termsPayload, termsProblem, type TermsValue } from "./PaymentTerms";
import { PurchaseTypeFields } from "./RequestFields";
import { ErrorState, Field, Loading, day, money } from "./shared";

const LABEL = "mb-1.5 block";
/** For a heading over a control that is not an input (the card styles only <label>). */
const SPAN_LABEL = "mb-1.5 block text-[12px] text-[#777777] dark:text-slate-400";
const FIELD = "w-full rounded-lg border bg-white px-3 outline-none focus:border-[#233353] dark:bg-[#071929]";
const AREA = "w-full rounded-lg border px-3 py-2 outline-none focus:border-[#233353]";
const LINE_LABEL = "mb-1 block text-[11px] text-[#777777] dark:text-slate-400";
const CELL =
  "field-compact w-full rounded-md border border-[#d1d1d1] bg-white px-2 py-1.5 text-[12px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";
/** Product, qty, unit, rate, disc %, GST %, total, remove - one row from tablet width up. */
const LINE_GRID = "md:grid-cols-[minmax(0,1fr)_72px_64px_104px_64px_72px_104px_32px]";
const LINK = "text-[11px] font-medium text-[#233353] hover:underline dark:text-sky-300";
/** The searchable pickers, drawn as the 39px fields around them. */
const PICKER =
  "h-[39px] rounded-lg border border-[#d1d1d1] bg-white px-3 text-[13px] text-[#141414] focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

type Line = {
  key: number;
  custom: boolean;
  /** Set when the line comes from the chosen requisition. */
  requisition_item_id: number | null;
  /** What the requisition asks for: the most this line may order. */
  max_quantity: number | null;
  sku: string;
  product_name: string;
  hsn: string;
  uom: string;
  quantity: string;
  unit_rate: string;
  discount_percent: string;
  gst_rate: string;
};

let nextKey = 1;
const blankLine = (custom = false): Line => ({
  key: nextKey++,
  custom,
  requisition_item_id: null,
  max_quantity: null,
  sku: "",
  product_name: "",
  hsn: "",
  uom: "Nos",
  quantity: "",
  unit_rate: "",
  discount_percent: "",
  gst_rate: "18",
});

/** As the server works it out: qty x rate less the discount, then GST.
 *  A line held to a vendor's quotation shows the quotation's own figures. */
const figures = (line: Line, quoted?: QuotedLine | null) => {
  if (quoted) {
    const taxable = quoted.quantity * quoted.unit_rate - quoted.discount_amount;
    const gst = (taxable * quoted.gst_rate) / 100;
    return { taxable, gst, total: quoted.total };
  }
  const taxable = (Number(line.quantity) || 0) * (Number(line.unit_rate) || 0) * (1 - (Number(line.discount_percent) || 0) / 100);
  const gst = (taxable * (Number(line.gst_rate) || 0)) / 100;
  return { taxable, gst, total: taxable + gst };
};

const hasProduct = (line: Line) =>
  line.requisition_item_id !== null || (line.custom ? line.product_name.trim() !== "" : line.sku !== "");
const num = (value: string) => (value === "" ? null : Number(value));

export default function PurchaseOrderForm() {
  const router = useRouter();
  const { addToast } = useUIStore();

  const [meta, setMeta] = useState<PurchaseOrderFormMeta | null>(null);
  const [prMeta, setPrMeta] = useState<RequisitionMeta | null>(null);
  const [procMeta, setProcMeta] = useState<ProcurementMeta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [vendors, setVendors] = useState<{ id: number; name: string; vendor_code: string }[]>([]);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);
  const [requisitions, setRequisitions] = useState<RequisitionOption[]>([]);
  const [prefill, setPrefill] = useState<RequisitionPrefill | null>(null);
  const [prefilling, setPrefilling] = useState(false);

  const [header, setHeader] = useState({
    company_id: "",
    vendor_id: "",
    purchase_type: "STOCK",
    purchase_type_other: "",
    department_id: "",
    expected_delivery: "",
    vendor_reference: "",
    purpose: "",
  });
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [terms, setTerms] = useState<TermsValue>(EMPTY_TERMS);
  const [address, setAddress] = useState({ bill_to: "", ship_to: "", warehouse_id: "" });
  const [conditions, setConditions] = useState({ delivery_terms: "", freight_terms: "", warranty_terms: "", terms: "", remarks: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setLoadError(null);
    Promise.all([
      getPurchaseOrderFormMetaApi(),
      getRequisitionMetaApi(),
      getProcurementMetaApi(),
      vendorOptionsApi(),
      getPurchaseOrderRequisitionsApi(),
    ])
      .then(([form, pr, proc, vendorList, open]) => {
        setMeta(form);
        setRequisitions(open);
        setPrMeta(pr);
        setProcMeta(proc);
        setVendors(vendorList);
        setConditions((c) => ({ ...c, terms: c.terms || form.terms.join("\n") }));
        setHeader((h) => ({
          ...h,
          department_id: h.department_id || (pr.me.department_id ? String(pr.me.department_id) : ""),
          company_id: h.company_id || (form.companies.length === 1 ? form.companies[0].id : ""),
        }));
      })
      .catch(() => setLoadError("Could not load the form. Check your connection and try again."));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const company = meta?.companies.find((c) => c.id === header.company_id) ?? null;

  /* The company decides the catalogue, the Bill To and the warehouses. */
  useEffect(() => {
    if (!company) {
      setCatalogue([]);
      return;
    }
    setAddress((a) => ({
      bill_to: company.bill_to,
      warehouse_id: company.warehouses[0]?.id ?? "",
      ship_to: company.warehouses[0]?.address ?? a.ship_to,
    }));
    setCatalogueError(null);
    getPurchaseOrderCatalogueApi(company.id)
      .then(setCatalogue)
      .catch(() => {
        setCatalogue([]);
        setCatalogueError("Could not load this company's products. Add items not in the catalogue, or try again.");
      });
  }, [company]);

  /* A requisition says where its goods are to go: that is the Ship To,
     over the company's own warehouse (this runs after the effect above). */
  const requested = prefill?.delivery_address
    ? [prefill.delivery_location, prefill.delivery_address].filter(Boolean).join("\n")
    : "";
  useEffect(() => {
    if (requested) setAddress((a) => ({ ...a, warehouse_id: "", ship_to: requested }));
  }, [requested, company]);

  /* The vendor brings their address, GSTIN and usual terms. */
  useEffect(() => {
    if (!header.vendor_id) {
      setVendor(null);
      return;
    }
    let live = true;
    getVendorApi(header.vendor_id)
      .then((v) => {
        if (!live) return;
        setVendor(v);
        // The vendor's usual payment terms, when none are chosen yet.
        if (v.payment_term_type) {
          setTerms((t) =>
            t.payment_term_type
              ? t
              : {
                  payment_term_type: v.payment_term_type || "",
                  advance_percent: v.advance_percent != null ? String(v.advance_percent) : t.advance_percent,
                  credit_days: v.credit_days != null ? String(v.credit_days) : "",
                  payment_mode: v.payment_mode || t.payment_mode,
                },
          );
        }
        setConditions((c) => ({
          ...c,
          freight_terms: c.freight_terms || v.freight_terms || "",
          warranty_terms: c.warranty_terms || v.warranty_terms || "",
        }));
      })
      .catch(() => live && setVendor(null));
    return () => {
      live = false;
    };
  }, [header.vendor_id]);

  const set = (key: keyof typeof header, value: string) => setHeader((h) => ({ ...h, [key]: value }));

  /* The vendor's quotation on the chosen requisition. A live one fixes the
     prices, as on the desk's comparison; an expired one is only a start. */
  const quote = prefill?.quotations.find((q) => String(q.vendor_id) === header.vendor_id) ?? null;
  const heldTo = quote && !quote.expired ? quote : null;
  const quotedLine = (line: Line) =>
    heldTo && line.requisition_item_id !== null ? heldTo.lines[String(line.requisition_item_id)] ?? null : null;

  /* Choosing a requisition fills the form from it; choosing none clears it. */
  const chooseRequisition = (id: string) => {
    if (!id) {
      setPrefill(null);
      setLines([blankLine()]);
      return;
    }
    setPrefilling(true);
    getPurchaseOrderRequisitionPrefillApi(id)
      .then((pr) => {
        setPrefill(pr);
        setHeader((h) => ({
          ...h,
          company_id: pr.company_id || h.company_id,
          department_id: pr.department_id ? String(pr.department_id) : h.department_id,
          purchase_type: pr.purchase_type && pr.purchase_type !== "SALES_ORDER" ? pr.purchase_type : h.purchase_type,
          purchase_type_other: pr.purchase_type_other || "",
          expected_delivery: pr.required_by && pr.required_by >= toDateInput(new Date()) ? pr.required_by : h.expected_delivery,
          purpose: pr.purpose || h.purpose,
          vendor_id: h.vendor_id || (pr.preferred_vendor_id ? String(pr.preferred_vendor_id) : ""),
        }));
        setLines(
          pr.items.map((item) => ({
            ...blankLine(),
            requisition_item_id: item.id,
            max_quantity: item.quantity,
            sku: item.sku || "",
            product_name: item.product_name,
            hsn: item.hsn || "",
            uom: item.uom || "Nos",
            quantity: String(item.quantity),
            unit_rate: item.est_unit_price != null ? String(item.est_unit_price) : "",
            gst_rate: item.tax_percent != null && [0, 5, 12, 18, 28].includes(item.tax_percent) ? String(item.tax_percent) : "18",
          })),
        );
      })
      .catch(() => addToast("Could not load that requisition. Try again.", "error"))
      .finally(() => setPrefilling(false));
  };

  /* "Create PO" on a purchase requisition opens the form already filled
     from it: once, when the lists have loaded. */
  const opened = useRef(false);
  useEffect(() => {
    if (!meta || opened.current) return;
    opened.current = true;
    const id = new URLSearchParams(window.location.search).get("requisition");
    if (id) chooseRequisition(id);
  });

  /* An expired quotation's prices are a starting point for the new ones. */
  const chooseVendor = (id: string) => {
    set("vendor_id", id);
    const old = prefill?.quotations.find((q) => String(q.vendor_id) === id && q.expired);
    if (!old) return;
    setLines((current) =>
      current.map((line) => {
        const was = line.requisition_item_id !== null ? old.lines[String(line.requisition_item_id)] : undefined;
        return was ? { ...line, unit_rate: String(was.unit_rate), gst_rate: String(was.gst_rate) } : line;
      }),
    );
  };
  const setLine = (key: number, patch: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const chooseProduct = (key: number, sku: string) => {
    const product = catalogue.find((p) => p.sku === sku);
    setLine(key, { sku, product_name: product?.name || sku, hsn: product?.hsn || "", uom: product?.unit || "Nos" });
  };

  const chooseCompany = (id: string) => {
    if (id === header.company_id) return;
    set("company_id", id);
    // Catalogue lines belong to the old company's catalogue.
    setLines((current) => current.map((l) => (l.custom ? l : { ...l, sku: "", product_name: "", hsn: "" })));
  };

  const chooseWarehouse = (id: string) => {
    const store = company?.warehouses.find((w) => w.id === id);
    setAddress((a) => ({ ...a, warehouse_id: id, ship_to: store ? store.address : a.ship_to }));
  };

  // A handful of lines: worked out on each render, nothing to cache.
  const totals = lines.reduce(
    (sum, line) => {
      const f = figures(line, quotedLine(line));
      return { taxable: sum.taxable + f.taxable, gst: sum.gst + f.gst, total: sum.total + f.total };
    },
    { taxable: 0, gst: 0, total: 0 },
  );
  const today = toDateInput(new Date());
  const gstRates = meta?.gst_rates.length ? meta.gst_rates : [0, 5, 12, 18, 28];

  const problem = (): string | null => {
    if (!header.company_id) return "Choose the company this PO is for.";
    if (!prefill && header.purchase_type === "OTHER" && !header.purchase_type_other.trim()) return "Specify the purchase type.";
    if (!header.vendor_id) return "Choose the vendor.";
    if (!header.expected_delivery) return "Enter the expected delivery date.";
    if (header.expected_delivery < today) return "The expected delivery date cannot be in the past.";
    const used = lines.filter(hasProduct);
    if (!used.length) return "Add at least one product.";
    if (used.some((l) => !(Number(l.quantity) > 0))) return "Every product needs a quantity.";
    const over = used.find((l) => l.max_quantity !== null && Number(l.quantity) > l.max_quantity);
    if (over) return `${over.product_name}: the requisition asks for ${over.max_quantity} ${over.uom}.`;
    const unquoted = heldTo ? used.find((l) => !quotedLine(l)) : undefined;
    if (unquoted) return `${heldTo?.vendor_name} did not quote for ${unquoted.product_name}. Remove it, or choose another vendor.`;
    if (used.some((l) => l.unit_rate === "" || Number(l.unit_rate) < 0)) return "Every product needs a rate.";
    if (used.some((l) => Number(l.discount_percent) > 100)) return "A discount cannot be over 100%.";
    const termsIssue = termsProblem(terms);
    if (termsIssue) return termsIssue;
    if (!address.ship_to.trim()) return "Enter where the goods are to be delivered (Ship To).";
    return null;
  };

  const save = async (submit: boolean) => {
    const issue = problem();
    if (issue) return addToast(issue, "error");
    setSaving(true);
    try {
      const answer = await createDirectPurchaseOrderApi({
        ...header,
        requisition_id: prefill?.id ?? null,
        vendor_id: Number(header.vendor_id),
        department_id: num(header.department_id),
        ...termsPayload(terms),
        bill_to: address.bill_to,
        ship_to: address.ship_to,
        delivery_terms: conditions.delivery_terms,
        freight_terms: conditions.freight_terms,
        warranty_terms: conditions.warranty_terms,
        terms: conditions.terms.split("\n").map((t) => t.trim()).filter(Boolean),
        remarks: conditions.remarks,
        items: lines.filter(hasProduct).map((l) => ({
          requisition_item_id: l.requisition_item_id,
          sku: l.custom || l.requisition_item_id !== null ? null : l.sku,
          product_name: l.product_name,
          hsn: l.hsn || null,
          uom: l.uom,
          quantity: num(l.quantity),
          unit_rate: num(l.unit_rate),
          discount_percent: num(l.discount_percent),
          gst_rate: num(l.gst_rate),
        })),
      });
      const po = answer.data;
      if (submit) {
        try {
          await purchaseOrderActionApi(po.id, "SUBMIT");
          addToast(`${po.po_number} created and sent for approval.`, "success");
        } catch {
          /* The API client shows why; the draft is saved, so open it. */
        }
      } else {
        addToast(answer.message || `${po.po_number} saved as a draft.`, "success");
      }
      router.push(`/procurement/purchase-orders/${po.id}`);
    } catch {
      /* the API client shows the server's reason; the form keeps its input */
    } finally {
      setSaving(false);
    }
  };

  if (loadError) return <ErrorState text={loadError} onRetry={load} />;
  if (!meta || !prMeta) return <Loading text="Loading the form..." />;

  const vendorAddress = vendor
    ? [vendor.address, [vendor.city, vendor.state, vendor.pin_code].filter(Boolean).join(", ")].filter(Boolean).join("\n")
    : "";
  const purchaseTypes = prMeta.purchase_types.filter((t) => t.value !== "SALES_ORDER");

  return (
    <div className="space-y-5 pb-8">
      <FormPageHeader
        title="Purchase Order"
        parentLabel="Purchase Order"
        currentLabel="New"
        actions={
          <>
            <CancelButton onClick={() => router.push("/procurement/purchase-orders")} />
            <DraftButton onClick={() => save(false)} disabled={saving} />
            <SubmitButton withIcon onClick={() => save(true)} disabled={saving}>
              {saving ? "Saving..." : "Send For Approval"}
            </SubmitButton>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <FormCard>
            {prefill?.request && (
              <FormSectionBlock first icon={<FiUser />} title="Requester Info">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="PR ID">{prefill.request.pr_number}</Field>
                  <Field label="Employee ID">{prefill.request.employee_id}</Field>
                  <Field label="Requester Name">{prefill.request.requester_name}</Field>
                  <Field label="Location">{prefill.request.requester_location}</Field>
                  <Field label="Department">{prefill.request.department_name}</Field>
                  <Field label="Required by">{day(prefill.request.required_by)}</Field>
                  <Field label="Cost Company">{prefill.request.company_name}</Field>
                  <Field label="Requisition Type">{prefill.request.purchase_type_label}</Field>
                </div>
              </FormSectionBlock>
            )}

            <FormSectionBlock first={!prefill?.request} icon={<FiFileText />} title="Order Details">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="sm:col-span-2 lg:col-span-3">
                  <span className={SPAN_LABEL}>Against Requisition</span>
                  <SearchableSelect
                    value={prefill ? String(prefill.id) : ""}
                    onChange={chooseRequisition}
                    disabled={prefilling}
                    placeholder="None: a new purchase"
                    emptyLabel="No approved requisition by that number or purpose."
                    buttonClassName={PICKER}
                    options={[
                      { id: "", name: "None: a new purchase" },
                      ...requisitions.map((r) => ({
                        id: String(r.id),
                        name: `${r.pr_number}${r.purpose ? `: ${r.purpose}` : ""}`,
                        hint: [r.company_name, r.requester_name, `${r.open_lines} line${r.open_lines === 1 ? "" : "s"} to order`]
                          .filter(Boolean)
                          .join(", "),
                        keywords: `${r.pr_number} ${r.purpose || ""} ${r.requester_name || ""}`,
                      })),
                    ]}
                  />
                  <p className="mt-1 text-[11px] text-[#777777] dark:text-slate-400">
                    {prefill
                      ? `Filled from ${prefill.pr_number}: its company, department, delivery date and the lines still to order.`
                      : requisitions.length
                        ? "Choose an approved Procurement Desk requisition to fill the form from it, or leave it for a new purchase."
                        : "No approved requisitions are waiting for a PO."}
                  </p>
                </div>
                <div>
                  <label className={LABEL} htmlFor="po-company">Company *</label>
                  <select
                    id="po-company"
                    className={FIELD}
                    value={header.company_id}
                    disabled={Boolean(prefill)}
                    onChange={(e) => chooseCompany(e.target.value)}
                  >
                    <option value="">Select company</option>
                    {meta.companies.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-1 lg:col-span-2">
                  <span className={SPAN_LABEL}>Vendor *</span>
                  <SearchableSelect
                    value={header.vendor_id}
                    onChange={chooseVendor}
                    placeholder={vendors.length ? "Select vendor" : "No approved vendors yet"}
                    emptyLabel="No approved vendor by that name."
                    buttonClassName={PICKER}
                    options={vendors.map((v) => ({ id: String(v.id), name: v.name, hint: v.vendor_code, keywords: v.vendor_code }))}
                  />
                </div>
                <PurchaseTypeFields
                  idPrefix="po"
                  types={purchaseTypes}
                  value={header.purchase_type}
                  other={header.purchase_type_other}
                  disabled={Boolean(prefill)}
                  onChange={(type) => set("purchase_type", type)}
                  onOtherChange={(text) => set("purchase_type_other", text)}
                  fieldClass={FIELD}
                  labelClass={LABEL}
                />
                <div>
                  <label className={LABEL} htmlFor="po-dept">Department{prMeta.departments.length ? " *" : ""}</label>
                  <select
                    id="po-dept"
                    className={FIELD}
                    value={header.department_id}
                    disabled={Boolean(prefill)}
                    onChange={(e) => set("department_id", e.target.value)}
                  >
                    <option value="">{prMeta.departments.length ? "Select department" : "No departments set up"}</option>
                    {prMeta.departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL} htmlFor="po-expected">Expected Delivery *</label>
                  <input
                    id="po-expected"
                    type="date"
                    min={today}
                    className={FIELD}
                    value={header.expected_delivery}
                    onChange={(e) => set("expected_delivery", e.target.value)}
                  />
                </div>
                <div>
                  <label className={LABEL} htmlFor="po-ref">Vendor Quotation Ref.</label>
                  <input id="po-ref" className={FIELD} placeholder="Optional" value={header.vendor_reference} onChange={(e) => set("vendor_reference", e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL} htmlFor="po-purpose">Purpose</label>
                  <input
                    id="po-purpose"
                    className={FIELD}
                    placeholder="Optional, e.g. stock for the Noida store"
                    value={header.purpose}
                    onChange={(e) => set("purpose", e.target.value)}
                  />
                </div>
              </div>
            </FormSectionBlock>

            <FormSectionBlock icon={<FiTruck />} title="Vendor Details">
              {vendor ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Vendor Name">{vendor.name}</Field>
                  <Field label="GST">{vendor.gstin}</Field>
                  <Field label="PAN">{vendor.pan}</Field>
                  <Field label="Contact Person">{vendor.contact_person}</Field>
                  <Field label="Designation">{vendor.designation}</Field>
                  <Field label="Phone">{vendor.mobile}</Field>
                  <Field label="Email"><span className="[overflow-wrap:anywhere]">{vendor.email}</span></Field>
                  <Field label="State">{vendor.state}</Field>
                  <div className="sm:col-span-2 lg:col-span-4"><Field label="Address"><span className="whitespace-pre-line">{vendorAddress}</span></Field></div>
                </div>
              ) : (
                <p className="text-[13px] text-[#777777] dark:text-slate-400">Choose the vendor above to see their details.</p>
              )}
            </FormSectionBlock>

            <FormSectionBlock
              icon={<FiBox />}
              title="Products"
              action={
                prefill ? undefined : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setLines((c) => [...c, blankLine()])}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 dark:border-[#17304a] dark:text-slate-200"
                  >
                    <FiPlus size={12} /> Add Product
                  </button>
                </div>
                )
              }
            >
              {!company && !prefill && (
                <p className="mb-2 text-[12px] text-[#777777] dark:text-slate-400">Choose the company first: its catalogue lists the products.</p>
              )}
              {quote && (
                <p className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-[#555555] dark:bg-[#0b2034] dark:text-slate-300">
                  {heldTo
                    ? `Prices are from ${quote.vendor_name}'s quotation ${quote.quotation_number} (${quote.version_label || "Original"}). To change them, record a revision on the Procurement Desk.`
                    : `${quote.vendor_name}'s quotation ${quote.quotation_number} has expired. Its prices are filled in to start from; what you save is recorded as its revision.`}
                </p>
              )}
              {catalogueError && <p role="alert" className="mb-2 text-[12px] text-rose-600">{catalogueError}</p>}
              <div className={`hidden gap-2 px-[9px] pb-1.5 text-[11px] text-[#777777] md:grid dark:text-slate-400 ${LINE_GRID}`}>
                <span>Product *</span>
                <span>Qty *</span>
                <span>Unit</span>
                <span>Rate (₹) *</span>
                <span>Disc %</span>
                <span>GST %</span>
                <span className="text-right">Total</span>
                <span className="sr-only">Remove</span>
              </div>
              <ol className="space-y-2">
                {lines.map((line, index) => {
                  const n = index + 1;
                  const fromPr = line.requisition_item_id !== null;
                  const quoted = quotedLine(line);
                  const fixed = Boolean(heldTo);
                  return (
                    <li key={line.key} className="rounded-lg border border-[#ececec] p-2 dark:border-[#17304a]">
                      <div className={`grid grid-cols-2 items-end gap-2 ${LINE_GRID}`}>
                        <div className="col-span-2 md:col-span-1">
                          <span className={`${LINE_LABEL} md:sr-only`}>Product {n} *</span>
                          {fromPr ? (
                            <p className="truncate py-1.5 text-[12px] font-medium text-[#141414] dark:text-white">{line.product_name}</p>
                          ) : line.custom ? (
                            <input
                              aria-label={`Product ${n}`}
                              className={CELL}
                              placeholder="Item not in the catalogue"
                              value={line.product_name}
                              onChange={(e) => setLine(line.key, { product_name: e.target.value })}
                            />
                          ) : (
                            <SearchableSelect
                              value={line.sku}
                              onChange={(sku) => chooseProduct(line.key, sku)}
                              disabled={!company}
                              placeholder={company ? "Select product" : "Choose the company first"}
                              emptyLabel="No product by that name or SKU."
                              buttonClassName={CELL}
                              options={catalogue.map((p) => ({ id: p.sku, name: p.name || p.sku, hint: p.sku, keywords: p.sku }))}
                            />
                          )}
                        </div>
                        <label className="block">
                          <span className={`${LINE_LABEL} md:sr-only`}>Qty *</span>
                          <input
                            type="number"
                            min="0"
                            max={line.max_quantity ?? undefined}
                            step="any"
                            inputMode="decimal"
                            readOnly={fixed}
                            className={CELL}
                            value={quoted ? String(quoted.quantity) : line.quantity}
                            onChange={(e) => setLine(line.key, { quantity: e.target.value })}
                          />
                        </label>
                        <label className="block">
                          <span className={`${LINE_LABEL} md:sr-only`}>Unit</span>
                          <input className={CELL} value={line.uom} readOnly={fromPr} onChange={(e) => setLine(line.key, { uom: e.target.value })} />
                        </label>
                        <label className="block">
                          <span className={`${LINE_LABEL} md:sr-only`}>Rate (₹) *</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            placeholder={fixed && !quoted ? "Not quoted" : "Per unit"}
                            readOnly={fixed}
                            className={CELL}
                            value={quoted ? String(quoted.unit_rate) : fixed ? "" : line.unit_rate}
                            onChange={(e) => setLine(line.key, { unit_rate: e.target.value })}
                          />
                        </label>
                        <label className="block">
                          <span className={`${LINE_LABEL} md:sr-only`}>Disc %</span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            inputMode="decimal"
                            readOnly={fixed}
                            className={CELL}
                            value={fixed ? "" : line.discount_percent}
                            placeholder={quoted && quoted.discount_amount ? money(quoted.discount_amount) : undefined}
                            onChange={(e) => setLine(line.key, { discount_percent: e.target.value })}
                          />
                        </label>
                        <label className="block">
                          <span className={`${LINE_LABEL} md:sr-only`}>GST %</span>
                          <select
                            className={CELL}
                            value={quoted ? String(quoted.gst_rate) : line.gst_rate}
                            disabled={fixed}
                            onChange={(e) => setLine(line.key, { gst_rate: e.target.value })}
                          >
                            {gstRates.map((g) => (
                              <option key={g} value={String(g)}>{g}%</option>
                            ))}
                          </select>
                        </label>
                        <p className="self-center text-right text-[12px] font-medium tabular-nums text-[#141414] dark:text-white">
                          <span className={`${LINE_LABEL} md:sr-only`}>Total</span>
                          {money(figures(line, quoted).total)}
                        </p>
                        <button
                          type="button"
                          aria-label={`Remove product ${n}`}
                          disabled={lines.length === 1}
                          onClick={() => setLines((c) => c.filter((l) => l.key !== line.key))}
                          className="col-span-2 justify-self-end rounded-md p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-30 md:col-span-1 dark:hover:bg-rose-950/20"
                        >
                          <FiTrash2 size={13} />
                        </button>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                        {!line.custom && line.sku && (
                          <span className="text-[11px] text-[#777777] dark:text-slate-400">
                            {line.sku}
                            {line.hsn ? `, HSN ${line.hsn}` : ""}
                          </span>
                        )}
                        {fromPr && line.max_quantity !== null && (
                          <span className="text-[11px] text-[#777777] dark:text-slate-400">
                            {line.max_quantity} {line.uom} still to order
                          </span>
                        )}
                        {fixed && !quoted && (
                          <span role="alert" className="text-[11px] text-rose-600">
                            {heldTo?.vendor_name} did not quote for this. Remove it, or choose another vendor.
                          </span>
                        )}
                        {!fromPr && (
                          <button
                            type="button"
                            className={LINK}
                            onClick={() => setLine(line.key, { custom: !line.custom, sku: "", product_name: "", hsn: "" })}
                          >
                            {line.custom ? "Pick from the catalogue instead" : "Item not in the catalogue?"}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <dl className="ml-auto mt-3 max-w-[280px] space-y-1 text-[13px]">
                {[
                  ["Taxable", totals.taxable],
                  ["GST", totals.gst],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-[#777777] dark:text-slate-400">{label}</dt>
                    <dd className="tabular-nums">{money(Number(value))}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3 border-t border-[#f3f3f3] pt-1 font-semibold dark:border-[#17304a]">
                  <dt>Grand total</dt>
                  <dd className="tabular-nums">{money(totals.total)}</dd>
                </div>
              </dl>
            </FormSectionBlock>

            <FormSectionBlock icon={<FiCreditCard />} title="Payment Schedule">
              <PaymentTermsFields value={terms} onChange={setTerms} meta={procMeta} total={totals.total} idPrefix="new-po-terms" />
              <p className="mt-2 text-[11px] text-[#777777] dark:text-slate-400">
                The instalments and their due dates are set from these terms and the expected delivery when the PO is saved.
              </p>
            </FormSectionBlock>

            <FormSectionBlock icon={<FiMapPin />} title="Delivery Address">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <label className={LABEL} htmlFor="po-bill">Bill To</label>
                  <textarea id="po-bill" rows={4} className={AREA} value={address.bill_to} onChange={(e) => setAddress((a) => ({ ...a, bill_to: e.target.value }))} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="po-ship">Ship To *</label>
                  {company && company.warehouses.length > 0 && (
                    <select
                      aria-label="Deliver to warehouse"
                      className={`${FIELD} mb-2`}
                      value={address.warehouse_id}
                      onChange={(e) => chooseWarehouse(e.target.value)}
                    >
                      {company.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                      <option value="">Another address</option>
                    </select>
                  )}
                  <textarea
                    id="po-ship"
                    rows={3}
                    className={AREA}
                    value={address.ship_to}
                    onChange={(e) => setAddress((a) => ({ ...a, ship_to: e.target.value, warehouse_id: "" }))}
                  />
                </div>
              </div>
            </FormSectionBlock>

            <FormSectionBlock icon={<FiFileText />} title="Terms">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className={LABEL} htmlFor="po-delivery">Delivery Terms</label>
                  <input id="po-delivery" className={FIELD} placeholder="e.g. Door delivery" value={conditions.delivery_terms} onChange={(e) => setConditions((c) => ({ ...c, delivery_terms: e.target.value }))} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="po-freight">Freight</label>
                  <input id="po-freight" className={FIELD} placeholder="e.g. Included" value={conditions.freight_terms} onChange={(e) => setConditions((c) => ({ ...c, freight_terms: e.target.value }))} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="po-warranty">Warranty</label>
                  <input id="po-warranty" className={FIELD} placeholder="e.g. 1 year" value={conditions.warranty_terms} onChange={(e) => setConditions((c) => ({ ...c, warranty_terms: e.target.value }))} />
                </div>
                <div className="sm:col-span-3">
                  <label className={LABEL} htmlFor="po-terms">Terms and Conditions (one per line)</label>
                  <textarea id="po-terms" rows={5} className={AREA} value={conditions.terms} onChange={(e) => setConditions((c) => ({ ...c, terms: e.target.value }))} />
                </div>
                <div className="sm:col-span-3">
                  <label className={LABEL} htmlFor="po-remarks">Remarks</label>
                  <textarea id="po-remarks" rows={2} className={AREA} value={conditions.remarks} onChange={(e) => setConditions((c) => ({ ...c, remarks: e.target.value }))} />
                </div>
              </div>
            </FormSectionBlock>
          </FormCard>
        </div>

        <div className="space-y-5 xl:sticky xl:top-[var(--form-header-offset,0px)] xl:self-start">
          <FormCard>
            <p className="text-[12px] text-[#777777] dark:text-slate-400">Summary</p>
            <dl className="mt-2 space-y-2 text-[13px]">
              {[
                ["Company", company?.name || "—"],
                ["Vendor", vendor?.name || "—"],
                ["Products", String(lines.filter(hasProduct).length)],
                ["Expected delivery", header.expected_delivery || "—"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="shrink-0 text-[#777777] dark:text-slate-400">{label}</dt>
                  <dd className="truncate text-right font-medium text-[#141414] dark:text-white">{value}</dd>
                </div>
              ))}
            </dl>
            {lines.some(hasProduct) && (
              <ul className="mt-3 space-y-2 border-t border-[#f3f3f3] pt-3 text-[12px] dark:border-[#17304a]">
                {lines.filter(hasProduct).map((line) => (
                  <li key={line.key} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-[#141414] dark:text-white">{line.product_name}</span>
                    <span className="shrink-0 text-[#777777] dark:text-slate-400">x{line.quantity || 0}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-[#f3f3f3] pt-3 text-[13px] dark:border-[#17304a]">
              <span className="text-[#777777] dark:text-slate-400">Grand total</span>
              <span className="font-semibold tabular-nums text-[#141414] dark:text-white">{money(totals.total)}</span>
            </p>
            {terms.payment_term_type && (
              <div className="mt-3 border-t border-[#f3f3f3] pt-3 text-[12px] dark:border-[#17304a]">
                <p className="text-[#777777] dark:text-slate-400">Payment Terms</p>
                <ul className="mt-1.5 space-y-1">
                  {previewInstalments(terms, totals.total).map((row) => (
                    <li key={row.label} className="flex items-baseline justify-between gap-3">
                      <span className="text-[#141414] dark:text-white">{row.pct}% {row.label}</span>
                      <span className="shrink-0 tabular-nums text-[#555555] dark:text-slate-300">{money(row.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-[#777777] dark:text-slate-400">
              Send For Approval puts it through the approval set for its amount. Save as Draft keeps it to finish later.
            </p>
          </FormCard>
        </div>
      </div>
    </div>
  );
}
