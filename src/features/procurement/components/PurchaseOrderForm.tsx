"use client";

/* Create Purchase Order, laid out as the design. The PR ID is chosen first and
 * brings who asked, where it goes and what to buy; further products can be
 * added beside its lines. Then the vendor and their bank, who to contact there
 * and the payment terms, with the summary and documents beside them. The server works out every figure again and builds
 * the instalments, so approvals, payments and Stock In run as for any PO.
 * The same form edits a draft, filled in with what it holds; its PR stays.
 * Needs purchase_order.manage and procurement.manage; the server checks. */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiBox, FiFile, FiInfo, FiMapPin, FiPlus, FiTrash2, FiUser, FiUserCheck, FiX } from "react-icons/fi";

import { FormCard, FormSectionBlock } from "@/components/crm/FormCard";
import FormPageHeader, { CancelButton, DraftButton, SubmitButton } from "@/components/crm/FormPageHeader";
import SearchableSelect from "@/components/ui/SearchableSelect";
import { uploadAttachments, type StoredAttachment } from "@/features/attachments/attachments.api";
import Dropzone from "@/features/attachments/Dropzone";
import { toDateInput } from "@/lib/datetime";
import { digits, emailError, mobileError } from "@/lib/fieldChecks";
import { DIAL_CODES, splitMobile } from "@/lib/regions";
import { useUIStore } from "@/lib/store/ui.store";

import {
  createDirectPurchaseOrderApi,
  errorDetail,
  getProcurementMetaApi,
  getPurchaseOrderCatalogueApi,
  getPurchaseOrderEditFormApi,
  getPurchaseOrderFormMetaApi,
  getPurchaseOrderRequisitionPrefillApi,
  getPurchaseOrderRequisitionsApi,
  getRequisitionMetaApi,
  getVendorApi,
  purchaseOrderActionApi,
  updateDirectPurchaseOrderApi,
  vendorOptionsApi,
  type CatalogueItem,
  type ProcurementMeta,
  type PurchaseOrder,
  type PurchaseOrderFormMeta,
  type PurchaseOrderItem,
  type QuotedLine,
  type RequisitionMeta,
  type RequisitionOption,
  type RequisitionPrefill,
  type Vendor,
} from "../api/procurement.api";
import PaymentTermsFields, { EMPTY_TERMS, previewInstalments, termsPayload, termsProblem, type TermsValue } from "./PaymentTerms";
import { InfoRow, PrSummary } from "./PreRequisitionParts";
import VendorBankDetails from "./VendorBankDetails";
import {
  CELL,
  DeliveryAddressFields,
  LINE_BOX,
  LINE_HEAD,
  QtyStepper,
  deliveryBody,
  deliveryOf,
  deliveryProblem,
  type Delivery,
} from "./RequestFields";
import { ErrorState, Loading, day, money } from "./shared";

const LABEL = "mb-1.5 block";
const FIELD = "w-full rounded-lg border bg-white px-3 outline-none focus:border-[#233353] dark:bg-[#071929]";
const AREA = "w-full rounded-lg border px-3 py-2 outline-none focus:border-[#233353]";
const BIG =
  "h-11 w-full rounded-lg border border-[#d1d1d1] bg-white px-4 text-[13px] text-[#141414] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";
const BIG_LABEL = "mb-1.5 block text-[12px] text-[#777777] dark:text-slate-400";
/** A choice shown in a "label: value" row. */
const ROW_CONTROL = `${CELL} h-9 !w-[240px] max-w-full font-normal`;
/** S.No, product, specification, category, quantity, tax, price, remove. */
const LINE_GRID = "xl:grid-cols-[52px_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1.1fr)_116px_92px_112px_44px]";
/** The searchable pickers, drawn as the fields around them. */
const PICKER =
  "h-11 rounded-lg border border-[#d1d1d1] bg-white px-4 text-[13px] text-[#141414] focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";
const ADDRESS_SWITCH = "mt-3 flex items-center gap-1 text-[12px] font-medium text-[#233353] hover:underline dark:text-sky-300";
const NO_CONTACT = { name: "", designation: "", dial: "+91", mobile: "", email: "" };

/** A line on the order: one of the chosen requisition's, or a product added here. */
type Line = {
  key: string;
  /** Null for a product added beyond the requisition. */
  requisition_item_id: number | null;
  /** What the requisition still has to order; an added product has no limit. */
  max_quantity: number | null;
  /** An added product's catalogue SKU; empty when its name is typed. */
  sku: string;
  typed: boolean;
  product_name: string;
  hsn: string;
  uom: string;
  specification: string;
  category: string;
  quantity: string;
  unit_rate: string;
  gst_rate: string;
};

const lineFrom = (item: RequisitionPrefill["items"][number]): Line => ({
  key: `pr-${item.id}`,
  requisition_item_id: item.id,
  max_quantity: item.quantity,
  sku: "",
  typed: false,
  product_name: item.product_name,
  hsn: item.hsn || "",
  uom: item.uom || "Nos",
  specification: item.specification || "",
  category: item.category || "",
  quantity: String(item.quantity),
  unit_rate: item.est_unit_price != null ? String(item.est_unit_price) : "",
  gst_rate: item.tax_percent != null && [0, 5, 12, 18, 28].includes(item.tax_percent) ? String(item.tax_percent) : "18",
});

const addedLine = (key: string): Line => ({
  key,
  requisition_item_id: null,
  max_quantity: null,
  sku: "",
  typed: false,
  product_name: "",
  hsn: "",
  uom: "Nos",
  specification: "",
  category: "",
  quantity: "1",
  unit_rate: "",
  gst_rate: "18",
});

/** A line of the draft being edited, with what it was ordered at. */
const lineOnOrder = (item: PurchaseOrderItem, open: RequisitionPrefill["items"]): Line => {
  const figuresOnOrder = { quantity: String(item.quantity), unit_rate: String(item.unit_rate), gst_rate: String(item.gst_rate) };
  const asked = open.find((row) => row.id === item.requisition_item_id);
  if (asked) return { ...lineFrom(asked), ...figuresOnOrder };
  return {
    ...addedLine(`kept-${item.id}`),
    /* A PR line with nothing left to order stays on screen, to be taken off
       by hand, rather than vanishing. */
    requisition_item_id: item.requisition_item_id ?? null,
    max_quantity: item.requisition_item_id == null ? null : 0,
    sku: item.sku || "",
    typed: !item.sku,
    product_name: item.product_name || "",
    hsn: item.hsn || "",
    uom: item.uom || "Nos",
    specification: item.description || "",
    ...figuresOnOrder,
  };
};

/** As the server works it out: qty x rate, then GST. A line held to a
 *  vendor's quotation shows the quotation's own figures. */
const figures = (line: Line, quoted?: QuotedLine | null) => {
  if (quoted) {
    const taxable = quoted.quantity * quoted.unit_rate - quoted.discount_amount;
    const gst = (taxable * quoted.gst_rate) / 100;
    return { taxable, gst, total: quoted.total };
  }
  const taxable = (Number(line.quantity) || 0) * (Number(line.unit_rate) || 0);
  const gst = (taxable * (Number(line.gst_rate) || 0)) / 100;
  return { taxable, gst, total: taxable + gst };
};

const num = (value: string) => (value === "" ? null : Number(value));

export default function PurchaseOrderForm({ orderId }: { orderId?: string }) {
  const router = useRouter();
  const { addToast } = useUIStore();

  const [meta, setMeta] = useState<PurchaseOrderFormMeta | null>(null);
  const [prMeta, setPrMeta] = useState<RequisitionMeta | null>(null);
  const [procMeta, setProcMeta] = useState<ProcurementMeta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [vendors, setVendors] = useState<{ id: number; name: string; vendor_code: string }[]>([]);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [requisitions, setRequisitions] = useState<RequisitionOption[]>([]);
  const [prefill, setPrefill] = useState<RequisitionPrefill | null>(null);
  const [prefilling, setPrefilling] = useState(false);
  /* The draft being edited; null on a new order. */
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  /* What a draft already says, so the defaults below do not write over it. */
  const keep = useRef({ company: false, contact: false, vendor: "" });
  /* The buyer chose an address other than the one on record. */
  const [otherAddress, setOtherAddress] = useState(false);

  const [header, setHeader] = useState({
    company_id: "",
    vendor_id: "",
    purchase_type: "",
    purchase_type_other: "",
    department_id: "",
    expected_delivery: "",
    vendor_reference: "",
    purpose: "",
  });
  const [lines, setLines] = useState<Line[]>([]);
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);
  const added = useRef(0);
  const asked = useRef(0);
  const [terms, setTerms] = useState<TermsValue>(EMPTY_TERMS);
  const [billTo, setBillTo] = useState("");
  const [delivery, setDelivery] = useState<Delivery>(() => deliveryOf(null));
  const [contact, setContact] = useState(NO_CONTACT);
  const [files, setFiles] = useState<StoredAttachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [conditions, setConditions] = useState({ delivery_terms: "", freight_terms: "", warranty_terms: "", terms: "", remarks: "" });
  const [saving, setSaving] = useState(false);

  /* Editing: the form as the draft has it. */
  const fill = useCallback(({ order: draft, prefill: pr }: { order: PurchaseOrder; prefill: RequisitionPrefill }) => {
    keep.current = { company: true, contact: Boolean(draft.contact_name), vendor: String(draft.vendor_id) };
    setOrder(draft);
    setPrefill(pr);
    setHeader({
      company_id: pr.company_id || "",
      vendor_id: String(draft.vendor_id),
      purchase_type: pr.purchase_type || "",
      purchase_type_other: pr.purchase_type_other || "",
      department_id: pr.department_id ? String(pr.department_id) : "",
      expected_delivery: draft.expected_delivery || "",
      vendor_reference: draft.vendor_reference || "",
      purpose: pr.purpose || "",
    });
    setLines((draft.items || []).map((item) => lineOnOrder(item, pr.items)));
    setTerms(
      draft.payment_term_type
        ? {
            payment_term_type: draft.payment_term_type,
            advance_percent: draft.advance_percent != null ? String(draft.advance_percent) : EMPTY_TERMS.advance_percent,
            credit_days: draft.credit_days != null ? String(draft.credit_days) : "",
            payment_mode: draft.payment_mode || EMPTY_TERMS.payment_mode,
          }
        : EMPTY_TERMS,
    );
    setBillTo(draft.bill_to || "");
    const mobile = splitMobile(draft.contact_mobile);
    setContact({ name: draft.contact_name || "", designation: draft.contact_designation || "", dial: mobile.dial, mobile: mobile.number, email: draft.contact_email || "" });
    setFiles(draft.attachments || []);
    setConditions({
      delivery_terms: draft.delivery_terms || "",
      freight_terms: draft.freight_terms || "",
      warranty_terms: draft.warranty_terms || "",
      terms: (draft.terms || []).join("\n"),
      remarks: draft.remarks || "",
    });
  }, []);

  const load = useCallback(() => {
    setLoadError(null);
    Promise.all([
      getPurchaseOrderFormMetaApi(),
      getRequisitionMetaApi(),
      getProcurementMetaApi(),
      vendorOptionsApi(),
      orderId ? Promise.resolve([]) : getPurchaseOrderRequisitionsApi(),
      orderId ? getPurchaseOrderEditFormApi(orderId) : Promise.resolve(null),
    ])
      .then(([form, pr, proc, vendorList, open, draft]) => {
        setMeta(form);
        setRequisitions(open);
        setPrMeta(pr);
        setProcMeta(proc);
        setVendors(vendorList);
        setConditions((c) => ({ ...c, terms: c.terms || form.terms.join("\n") }));
        if (draft) fill(draft);
      })
      .catch((failure) => setLoadError(errorDetail(failure, "Could not load the form. Check your connection and try again.")));
  }, [orderId, fill]);

  useEffect(() => {
    load();
  }, [load]);

  const company = meta?.companies.find((c) => c.id === header.company_id) ?? null;

  /* The company decides the Bill To and, for a requisition without one
     address of its own, the warehouse offered first. */
  useEffect(() => {
    if (!company) return;
    /* A draft keeps its own Bill To and address. */
    if (keep.current.company) {
      keep.current.company = false;
      return;
    }
    setBillTo(company.bill_to);
    const first = prMeta?.warehouses.find((w) => w.company_id === company.id);
    setDelivery(first ? { ...deliveryOf(null), choice: first.id, address: first.address } : deliveryOf(null));
  }, [company, prMeta]);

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
        /* A draft opening with its own vendor keeps what was saved for them. */
        const saved = keep.current.vendor === String(v.id);
        keep.current.vendor = "";
        /* The contact is the vendor's: a new vendor brings theirs. */
        const mobile = splitMobile(v.mobile);
        if (!(saved && keep.current.contact)) {
          setContact({ name: v.contact_person || "", designation: v.designation || "", dial: mobile.dial, mobile: mobile.number, email: v.email || "" });
        }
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
        if (!saved) {
          setConditions((c) => ({
            ...c,
            freight_terms: c.freight_terms || v.freight_terms || "",
            warranty_terms: c.warranty_terms || v.warranty_terms || "",
          }));
        }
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

  /* The PR ID fills the form. */
  const chooseRequisition = (id: string) => {
    if (!id) return;
    setPrefilling(true);
    getPurchaseOrderRequisitionPrefillApi(id)
      .then((pr) => {
        setOtherAddress(false);
        setPrefill(pr);
        setCatalogue([]);
        setHeader((h) => ({
          ...h,
          company_id: pr.company_id || "",
          department_id: pr.department_id ? String(pr.department_id) : "",
          purchase_type: pr.purchase_type || "",
          purchase_type_other: pr.purchase_type_other || "",
          expected_delivery: pr.required_by && pr.required_by >= toDateInput(new Date()) ? pr.required_by : "",
          purpose: pr.purpose || "",
          vendor_id: h.vendor_id || (pr.preferred_vendor_id ? String(pr.preferred_vendor_id) : ""),
        }));
        setLines(pr.items.map(lineFrom));
      })
      .catch(() => addToast("Could not load that requisition. Try again.", "error"))
      .finally(() => setPrefilling(false));
  };

  /* "Create PO" on a purchase requisition opens the form already filled
     from it: once, when the lists have loaded. */
  const opened = useRef(false);
  useEffect(() => {
    if (!meta || orderId || opened.current) return;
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
        const was = old.lines[String(line.requisition_item_id)];
        return was ? { ...line, unit_rate: String(was.unit_rate), gst_rate: String(was.gst_rate) } : line;
      }),
    );
  };
  const setLine = (key: string, patch: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  /* The picker asks as it is typed in; an answer overtaken by a later
     question is dropped. */
  const searchCatalogue = (term: string) => {
    const request = ++asked.current;
    setCatalogueError(null);
    getPurchaseOrderCatalogueApi(header.company_id, term)
      .then((rows) => request === asked.current && setCatalogue(rows))
      .catch(() => request === asked.current && setCatalogueError("Could not load this company's products. Type the name instead, or try again."));
  };
  const chooseProduct = (key: string, sku: string) => {
    const product = catalogue.find((p) => p.sku === sku);
    if (product) setLine(key, { sku, product_name: product.name || sku, hsn: product.hsn || "", uom: product.unit || "Nos" });
  };

  const attach = async (list: File[]) => {
    setUploading(list.length);
    try {
      const stored = await uploadAttachments(list, (file, why) => addToast(`${file.name}: ${why}`, "error"));
      setFiles((current) => [...current, ...stored]);
    } finally {
      setUploading(0);
    }
  };

  // A handful of lines: worked out on each render, nothing to cache.
  const totals = lines.reduce(
    (sum, line) => {
      const f = figures(line, quotedLine(line));
      return { taxable: sum.taxable + f.taxable, gst: sum.gst + f.gst, total: sum.total + f.total };
    },
    { taxable: 0, gst: 0, total: 0 },
  );
  /* Transport a draft pays separately stays on it. */
  const transport = order?.transport_charge || 0;
  const payableTotal = totals.total + transport;
  const stores = prMeta?.warehouses.filter((w) => w.company_id === header.company_id) ?? [];
  const store = stores.find((w) => w.id === delivery.choice);
  const fromRequisition = prefill?.delivery_address
    ? [prefill.delivery_location, prefill.delivery_address].filter(Boolean).join("\n")
    : "";
  /* The address already given: the draft's, else the PR's one address. It is
     used until the buyer chooses another. */
  const onRecord = order ? order.ship_to || "" : fromRequisition;
  const keepsAddress = Boolean(onRecord) && !otherAddress;
  const shipParts = keepsAddress ? null : deliveryBody(delivery).delivery_parts;
  const shipTo = keepsAddress ? onRecord : store ? [store.name, store.address].join("\n") : "";
  /* Files on a vendor's quotation belong to that vendor: they are not carried
     to another, and are not taken off here. */
  const quotedBy = order && prefill?.quotations.find((q) => q.id === order.quotation_id);
  const vendorKeys = new Set(quotedBy ? (order?.attachments || []).map((file) => file.key) : []);
  const sameVendor = Boolean(order) && header.vendor_id === String(order?.vendor_id);
  const sentFiles = sameVendor ? files : files.filter((file) => !vendorKeys.has(file.key));
  const today = toDateInput(new Date());
  const gstRates = meta?.gst_rates.length ? meta.gst_rates : [0, 5, 12, 18, 28];

  const problem = (): string | null => {
    if (!prefill) return "Choose the PR ID: the order is filled from it.";
    if (!header.vendor_id) return "Choose the vendor.";
    if (!header.expected_delivery) return "Enter the required by date.";
    if (header.expected_delivery < today) return "The required by date cannot be in the past.";
    if (!contact.name.trim()) return "Enter the contact's full name.";
    if (!contact.designation.trim()) return "Enter the contact's designation.";
    if (contact.dial === "+91") {
      const wrong = mobileError(contact.mobile, { required: true });
      if (wrong) return wrong;
    } else if (digits(contact.mobile).length < 6 || digits(contact.mobile).length > 15) {
      return "Enter the contact's mobile number.";
    }
    const badEmail = emailError(contact.email, { required: true });
    if (badEmail) return badEmail;
    if (!lines.some((l) => l.requisition_item_id !== null)) return "Keep at least one line of the PR on the order.";
    if (lines.some((l) => !l.product_name.trim())) return "Choose or type a product on every added line, or remove the line.";
    const empty = lines.find((l) => !(Number(l.quantity) > 0));
    if (empty) return `${empty.product_name}: enter the quantity.`;
    const over = lines.find((l) => l.max_quantity !== null && Number(l.quantity) > l.max_quantity);
    if (over) return `${over.product_name}: the requisition asks for ${over.max_quantity} ${over.uom}.`;
    const unquoted = heldTo ? lines.find((l) => l.requisition_item_id !== null && !quotedLine(l)) : undefined;
    if (unquoted) return `${heldTo?.vendor_name} did not quote for ${unquoted.product_name}. Remove it, or choose another vendor.`;
    const unpriced = lines.find((l) => l.unit_rate === "" || Number(l.unit_rate) < 0);
    if (unpriced) return `${unpriced.product_name}: enter the price.`;
    const termsIssue = termsProblem(terms);
    if (termsIssue) return termsIssue;
    if (!keepsAddress) {
      const missing = deliveryProblem(delivery);
      if (missing) return `Delivery address: ${missing.replace(/\.$/, "")}.`;
    }
    return null;
  };

  const save = async (submit: boolean) => {
    const issue = problem();
    if (issue) return addToast(issue, "error");
    setSaving(true);
    try {
      const payload = {
        ...header,
        requisition_id: prefill?.id,
        vendor_id: Number(header.vendor_id),
        department_id: num(header.department_id),
        ...termsPayload(terms),
        bill_to: billTo,
        ship_to: shipParts ? "" : shipTo,
        ship_parts: shipParts,
        contact_name: contact.name,
        contact_designation: contact.designation,
        contact_dial_code: contact.dial,
        contact_mobile: contact.mobile,
        contact_email: contact.email,
        attachments: sentFiles,
        delivery_terms: conditions.delivery_terms,
        freight_terms: conditions.freight_terms,
        warranty_terms: conditions.warranty_terms,
        terms: conditions.terms.split("\n").map((t) => t.trim()).filter(Boolean),
        remarks: conditions.remarks,
        items: lines.map((l) => ({
          requisition_item_id: l.requisition_item_id,
          ...(l.requisition_item_id === null && { sku: l.sku || null, description: l.specification || null }),
          product_name: l.product_name,
          hsn: l.hsn || null,
          uom: l.uom,
          quantity: num(l.quantity),
          unit_rate: num(l.unit_rate),
          gst_rate: num(l.gst_rate),
        })),
      };
      const answer = order ? await updateDirectPurchaseOrderApi(order.id, payload) : await createDirectPurchaseOrderApi(payload);
      const po = answer.data;
      if (submit) {
        try {
          await purchaseOrderActionApi(po.id, "SUBMIT");
          addToast(`${po.po_number} ${order ? "saved" : "created"} and sent for approval.`, "success");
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

  const request = prefill?.request;
  const vendorAddress = vendor?.address || "";
  const fields = prefill?.delivery_fields;
  const rates = [...new Set(lines.map((l) => String(quotedLine(l)?.gst_rate ?? l.gst_rate)))];
  const shown = (value: number) => (lines.length ? money(value) : "-");
  const setContactField = (key: keyof typeof contact, value: string) => setContact((c) => ({ ...c, [key]: value }));
  const addedCount = lines.filter((l) => l.requisition_item_id === null).length;
  /* Lines of the PR taken off the order, to put back. */
  const removed = prefill?.items.filter((item) => !lines.some((l) => l.requisition_item_id === item.id)) ?? [];
  const requiredFromPr = Boolean(prefill?.required_by && prefill.required_by >= today);
  /* A purchase order is raised on a purchase requisition. */
  const offered = requisitions.filter((r) => r.purchase_number || r.id === prefill?.id);

  return (
    <div className="space-y-5 pb-8">
      <FormPageHeader
        title={order ? "Edit Purchase Order" : "Create Purchase Order"}
        parentLabel={order ? "Purchase Order" : "Creating PO"}
        currentLabel={order ? `#${order.po_number}` : "New"}
        badge="Draft"
        actions={
          <>
            <CancelButton onClick={() => router.push(order ? `/procurement/purchase-orders/${order.id}` : "/procurement/purchase-orders")} />
            <DraftButton onClick={() => save(false)} disabled={saving || uploading > 0} />
            <SubmitButton withIcon onClick={() => save(true)} disabled={saving || uploading > 0}>
              {saving ? "Saving..." : "Send For Approval"}
            </SubmitButton>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <FormCard className="min-w-0">
          <FormSectionBlock first icon={<FiInfo />} title="Requester Info">
            <dl className="mt-4 grid grid-cols-1 items-center gap-x-8 gap-y-3 md:grid-cols-2">
              <InfoRow label="PO ID" value={order ? `#${order.po_number}` : meta.next_number ? `#${meta.next_number}` : ""} />
              <InfoRow
                className="!items-center"
                label="PR ID"
                value={
                  order ? (
                    `#${order.pr_number}`
                  ) : (
                  <SearchableSelect
                    value={prefill ? String(prefill.id) : ""}
                    onChange={chooseRequisition}
                    disabled={prefilling}
                    placeholder={offered.length ? "Select PR ID" : "No approved PR to order"}
                    emptyLabel="No approved purchase requisition by that number."
                    buttonClassName={`${ROW_CONTROL} !h-9`}
                    className="w-[240px] max-w-full"
                    options={offered.map((r) => ({
                      id: String(r.id),
                      name: `#${r.purchase_number || r.pr_number}`,
                      hint: [r.requester_name, r.purpose, `${r.open_lines} line${r.open_lines === 1 ? "" : "s"}`].filter(Boolean).join(", "),
                      keywords: `${r.purchase_number || ""} ${r.pr_number} ${r.purpose || ""} ${r.requester_name || ""}`,
                    }))}
                  />
                  )
                }
              />
              <InfoRow label="Employee ID" value={request?.employee_id} />
              <InfoRow label="Location" value={request?.requester_location} />
              <InfoRow
                className="!items-center"
                label="Required by"
                value={
                  !prefill ? "" : requiredFromPr && !order ? day(header.expected_delivery) : (
                    /* A draft's own date, or a new one when the PR's has passed. */
                    <input type="date" aria-label="Required by" min={today} className={ROW_CONTROL} value={header.expected_delivery} onChange={(e) => set("expected_delivery", e.target.value)} />
                  )
                }
              />
              <InfoRow label="Created by" value={request?.requester_name} />
              <InfoRow label="Department" value={request?.department_name} />
              <InfoRow label="Cost Company" value={request?.company_name} />
              <InfoRow label="Requisition Type" value={request?.purchase_type_label} />
            </dl>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiMapPin />} title="Delivery Address">
            <div className="mt-4">
              {prefill && !keepsAddress ? (
                /* No one address on record, or another was asked for. */
                <>
                  <DeliveryAddressFields lines={[delivery]} stores={stores} onChange={setDelivery} />
                  {onRecord && (
                    <button type="button" className={ADDRESS_SWITCH} onClick={() => setOtherAddress(false)}>
                      Use the {order ? "order's" : "PR's"} address instead
                    </button>
                  )}
                </>
              ) : (
                <>
                  <dl className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
                    {order || (fromRequisition && !fields) ? (
                      <InfoRow className="md:col-span-2" label="Address" value={<span className="whitespace-pre-line">{onRecord}</span>} />
                    ) : (
                      <>
                        <InfoRow label="Country" value={fields?.country} />
                        <InfoRow label="Street Address" value={fields ? [fields.line1, fields.line2].filter(Boolean).join(", ") : ""} />
                        <InfoRow label="Pincode" value={fields?.pincode} />
                        <InfoRow label="City" value={fields?.city} />
                        <InfoRow label="State" value={fields?.state} />
                      </>
                    )}
                  </dl>
                  {keepsAddress && (
                    <button
                      type="button"
                      className={ADDRESS_SWITCH}
                      onClick={() => {
                        setDelivery(deliveryOf(null));
                        setOtherAddress(true);
                      }}
                    >
                      <FiPlus size={12} /> Use another address
                    </button>
                  )}
                </>
              )}
            </div>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiUser />} title="Vendor Details">
            <div className="mt-4">
              <span className={BIG_LABEL}>Vendor ID *</span>
              <SearchableSelect
                value={header.vendor_id}
                onChange={chooseVendor}
                placeholder={vendors.length ? "Select here" : "No approved vendors yet"}
                emptyLabel="No approved vendor by that name or ID."
                buttonClassName={PICKER}
                options={vendors.map((v) => ({ id: String(v.id), name: `${v.vendor_code}, ${v.name}`, keywords: `${v.vendor_code} ${v.name}` }))}
              />
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
              <InfoRow label="Vendor Name" value={vendor?.name} />
              <InfoRow label="Vendor website" value={vendor?.website} />
              <InfoRow label="GST" value={vendor?.gstin} />
              <InfoRow label="PAN" value={vendor?.pan} />
              <InfoRow label="COI Number" value={vendor?.coi_number} />
              <InfoRow label="Registration" value={[vendor?.registration_type, vendor?.registration_no].filter(Boolean).join(", ")} />
              <InfoRow label="Contact Person" value={vendor?.contact_person} />
              <InfoRow label="Designation" value={vendor?.designation} />
              <InfoRow label="Phone" value={vendor?.mobile} />
              <InfoRow label="Email" value={vendor?.email} />
              <InfoRow label="Address" value={vendorAddress} />
              <InfoRow label="State" value={vendor?.state} />
              <InfoRow label="City" value={vendor?.city} />
              <InfoRow label="Pincode" value={vendor?.pin_code} />
            </dl>
          </FormSectionBlock>

          <VendorBankDetails vendor={vendor} mayEdit={Boolean(procMeta?.permissions["vendor.manage"])} onSaved={setVendor} />

          <FormSectionBlock icon={<FiUserCheck />} title="Primary Contact">
            <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
              <div>
                <label className={BIG_LABEL} htmlFor="po-contact-name">Full Name *</label>
                <input id="po-contact-name" className={BIG} maxLength={150} required value={contact.name} onChange={(e) => setContactField("name", e.target.value)} />
              </div>
              <div>
                <label className={BIG_LABEL} htmlFor="po-contact-designation">Designation *</label>
                <input id="po-contact-designation" className={BIG} maxLength={100} required value={contact.designation} onChange={(e) => setContactField("designation", e.target.value)} />
              </div>
              <div>
                <label className={BIG_LABEL} htmlFor="po-contact-mobile">Mobile Number *</label>
                <div className="flex gap-2">
                  <select aria-label="Country code" className={`${BIG} !w-[104px] !px-2`} value={contact.dial} onChange={(e) => setContactField("dial", e.target.value)}>
                    {DIAL_CODES.map((dial) => (
                      <option key={dial.code} value={dial.code}>{dial.flag} {dial.code}</option>
                    ))}
                  </select>
                  <input id="po-contact-mobile" className={BIG} type="tel" inputMode="numeric" maxLength={15} required value={contact.mobile} onChange={(e) => setContactField("mobile", e.target.value.replace(/[^\d ]/g, ""))} />
                </div>
              </div>
              <div>
                <label className={BIG_LABEL} htmlFor="po-contact-email">Email Address *</label>
                <input id="po-contact-email" className={BIG} type="email" maxLength={200} required value={contact.email} onChange={(e) => setContactField("email", e.target.value)} />
              </div>
            </div>
          </FormSectionBlock>

          <FormSectionBlock
            icon={<FiBox />}
            title="Products & Order Items"
            action={
              <button
                type="button"
                disabled={!prefill}
                title={prefill ? undefined : "Choose the PR ID first"}
                onClick={() => {
                  const key = `added-${++added.current}`;
                  setLines((c) => [...c, addedLine(key)]);
                }}
                className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#243454] px-3 py-2 text-[12px] font-medium text-white hover:bg-[#18243a] disabled:opacity-50"
              >
                <FiPlus size={12} /> Add Product
              </button>
            }
          >
            {quote && (
              <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-[#555555] dark:bg-[#0b2034] dark:text-slate-300">
                {heldTo
                  ? `Prices are from ${quote.vendor_name}'s quotation ${quote.quotation_number} (${quote.version_label || "Original"}). To change them, record a revision of the quotation.`
                  : `${quote.vendor_name}'s quotation ${quote.quotation_number} has expired. Its prices are filled in to start from; what you save is recorded as its revision.`}
              </p>
            )}
            <div className="mt-4 rounded-xl border border-[#e4e4e4] dark:border-[#17304a]">
              <div className={`hidden border-b border-[#e4e4e4] text-[12px] text-[#777777] xl:grid dark:border-[#17304a] dark:text-slate-400 ${LINE_GRID}`} aria-hidden>
                {["S.No", "Product", "Specification", "Category", "Qty", "Tax", "Unit Price", ""].map((heading, i) => (
                  <span key={heading || "remove"} className={`${LINE_HEAD} ${i === 0 ? "text-center" : ""}`}>{heading}</span>
                ))}
              </div>
              {!lines.length && (
                <p className="px-3 py-5 text-center text-[12px] text-slate-400">{prefill ? "Every line has been taken off the order." : "Choose the PR ID to bring in its items."}</p>
              )}
              <ol className="max-xl:divide-y max-xl:divide-[#f3f3f3] xl:py-1.5 dark:max-xl:divide-[#17304a]">
                {lines.map((line, index) => {
                  const n = index + 1;
                  const { key } = line;
                  const fromPr = line.requisition_item_id !== null;
                  const name = line.product_name || `product ${n}`;
                  const quoted = quotedLine(line);
                  /* A quotation fixes the PR's lines, never one added here. */
                  const fixed = Boolean(heldTo) && fromPr;
                  const cell = "col-span-2 min-w-0 xl:col-span-1 xl:px-2.5";
                  const label = "mb-1 block text-[11px] text-[#777777] xl:sr-only";
                  const text = "block text-[12px] text-[#141414] [overflow-wrap:anywhere] dark:text-slate-200";
                  return (
                    <li key={key} className={`grid grid-cols-2 items-center gap-2 px-3 py-3 xl:gap-0 xl:px-0 xl:py-2 ${LINE_GRID}`}>
                      <span className="col-span-2 text-[12px] text-[#141414] xl:col-span-1 xl:text-center dark:text-white">
                        <span className="xl:hidden">Item </span>{n}
                      </span>
                      <div className={cell}>
                        <span className={label}>Product</span>
                        {fromPr ? (
                          <span className={text}>{name}</span>
                        ) : (
                          <>
                            {line.typed ? (
                              <input
                                aria-label={`Name of product ${n}`}
                                className={LINE_BOX}
                                maxLength={300}
                                placeholder="Product name"
                                value={line.product_name}
                                onChange={(e) => setLine(key, { product_name: e.target.value })}
                              />
                            ) : (
                              <SearchableSelect
                                value={line.sku}
                                onChange={(sku) => chooseProduct(key, sku)}
                                onSearch={searchCatalogue}
                                placeholder="Select product"
                                emptyLabel="No product by that name or SKU."
                                buttonClassName={LINE_BOX}
                                options={[
                                  /* The one chosen stays listed, whatever was searched since. */
                                  ...(line.sku && !catalogue.some((p) => p.sku === line.sku) ? [{ id: line.sku, name: line.product_name, hint: line.sku }] : []),
                                  ...catalogue.map((p) => ({ id: p.sku, name: p.name || p.sku, hint: p.sku })),
                                ]}
                              />
                            )}
                            <button
                              type="button"
                              className="mt-1 text-left text-[11px] font-medium text-[#233353] hover:underline dark:text-sky-300"
                              onClick={() => setLine(key, { typed: !line.typed, sku: "", product_name: "", hsn: "", uom: "Nos" })}
                            >
                              {line.typed ? "Pick from the catalogue" : "Not in the catalogue?"}
                            </button>
                            {!line.typed && catalogueError && <span role="alert" className="mt-1 block text-[11px] text-rose-600">{catalogueError}</span>}
                          </>
                        )}
                        {fixed && !quoted && (
                          <span role="alert" className="mt-1 block text-[11px] text-rose-600">{heldTo?.vendor_name} did not quote for this. Remove it, or choose another vendor.</span>
                        )}
                      </div>
                      <div className={cell}>
                        <span className={label}>Specification</span>
                        {fromPr ? (
                          <span className={`${text} whitespace-pre-line`}>{line.specification || "—"}</span>
                        ) : (
                          <input aria-label={`Specification of ${name}`} className={LINE_BOX} maxLength={500} placeholder="Optional" value={line.specification} onChange={(e) => setLine(key, { specification: e.target.value })} />
                        )}
                      </div>
                      <div className={cell}>
                        <span className={label}>Category</span>
                        {fromPr ? (
                          <span className={text}>{line.category || "—"}</span>
                        ) : (
                          <span className="inline-block rounded-md bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Not on the PR</span>
                        )}
                      </div>
                      <div className="col-span-2 flex items-center gap-2 xl:col-span-1 xl:justify-center">
                        <span className="text-[11px] text-[#777777] xl:hidden">Qty</span>
                        {fixed ? (
                          <span className="text-[12px]">{quoted ? quoted.quantity : line.quantity}</span>
                        ) : (
                          <QtyStepper
                            bare
                            name={name}
                            value={line.quantity}
                            /* Never more than the PR still has to order. */
                            onChange={(quantity) => setLine(key, { quantity: line.max_quantity !== null && Number(quantity) > line.max_quantity ? String(line.max_quantity) : quantity })}
                          />
                        )}
                      </div>
                      <label className="block min-w-0 xl:px-2.5">
                        <span className={label}>Tax<span className="sr-only"> (GST %) of {name}</span></span>
                        <select className={LINE_BOX} value={quoted ? String(quoted.gst_rate) : line.gst_rate} disabled={fixed} onChange={(e) => setLine(key, { gst_rate: e.target.value })}>
                          {gstRates.map((g) => (
                            <option key={g} value={String(g)}>{g}%</option>
                          ))}
                        </select>
                      </label>
                      <label className="block min-w-0 xl:px-2.5">
                        <span className={label}>Unit Price<span className="sr-only"> of {name}</span></span>
                        <input className={LINE_BOX} type="number" min="0" step="any" inputMode="decimal" placeholder="-" readOnly={fixed} value={quoted ? String(quoted.unit_rate) : fixed ? "" : line.unit_rate} onChange={(e) => setLine(key, { unit_rate: e.target.value })} />
                      </label>
                      <button
                        type="button"
                        aria-label={`Remove ${name}`}
                        onClick={() => setLines((c) => c.filter((l) => l.key !== key))}
                        className="col-span-2 justify-self-end rounded-md p-2 text-rose-500 hover:bg-rose-50 xl:col-span-1 xl:justify-self-center dark:hover:bg-rose-950/20"
                      >
                        <FiTrash2 size={14} />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>

            {removed.length > 0 && (
              <p className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-[#777777] dark:text-slate-400">
                Taken off this order:
                {removed.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`Put ${item.product_name} back`}
                    onClick={() => setLines((c) => [...c, lineFrom(item)])}
                    className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[#233353] hover:bg-slate-50 dark:border-[#17304a] dark:text-sky-300 dark:hover:bg-[#0b2034]"
                  >
                    <FiPlus size={11} /> {item.product_name}
                  </button>
                ))}
              </p>
            )}
            {addedCount > 0 && (
              <p className="mt-3 text-[12px] text-amber-800 dark:text-amber-300">
                {addedCount === 1 ? "1 product is" : `${addedCount} products are`} not on the PR. The requisition stays as approved; this order&apos;s approval covers {addedCount === 1 ? "it" : "them"}.
              </p>
            )}

            <dl className="ml-auto mt-4 max-w-[320px] divide-y divide-[#f3f3f3] text-[13px] dark:divide-[#17304a]">
              {[
                ["Subtotal", shown(totals.taxable)],
                [rates.length === 1 ? `GST (${rates[0]}%)` : "GST", shown(totals.gst)],
                ...(transport ? [["Transport", money(transport)]] : []),
                ["Total Payable", shown(payableTotal)],
                /* Nothing is paid until the order is approved. */
                ["Amount Paid", money(0)],
                ["Balance Due", shown(payableTotal)],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-2">
                  <dt className="text-[#777777] dark:text-slate-400">{label}:</dt>
                  <dd className={`tabular-nums ${label === "Amount Paid" ? "text-rose-600" : "font-medium text-[#141414] dark:text-white"}`}>{value}</dd>
                </div>
              ))}
            </dl>
          </FormSectionBlock>

          <div className="mt-6">
            {/* The split shows beside the form, as the design has it. */}
            <PaymentTermsFields value={terms} onChange={setTerms} meta={procMeta} idPrefix="new-po-terms" />
          </div>

          <details className="mt-6 rounded-xl border border-[#e4e4e4] px-4 py-3 dark:border-[#17304a]">
            <summary className="cursor-pointer text-[13px] font-medium text-[#474747] dark:text-slate-200">Billing, terms and remarks</summary>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className={LABEL} htmlFor="po-ref">Vendor Quotation Ref.</label>
                <input id="po-ref" className={FIELD} placeholder="Optional" value={header.vendor_reference} onChange={(e) => set("vendor_reference", e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL} htmlFor="po-purpose">Purpose</label>
                <input id="po-purpose" className={FIELD} placeholder="Optional, e.g. stock for the Noida store" value={header.purpose} onChange={(e) => set("purpose", e.target.value)} />
              </div>
              <div className="sm:col-span-3">
                <label className={LABEL} htmlFor="po-bill">Bill To</label>
                <textarea id="po-bill" rows={3} className={AREA} value={billTo} onChange={(e) => setBillTo(e.target.value)} />
              </div>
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
          </details>
        </FormCard>

        <div className="xl:sticky xl:top-[var(--form-header-offset,0px)] xl:self-start">
          <FormCard>
            <PrSummary
              title="Purchase order Summary"
              totalLabel="Total Amount"
              total={payableTotal}
              rows={lines.map((line) => ({
                key: line.key,
                name: line.product_name || "New product",
                detail: line.specification,
                quantity: quotedLine(line)?.quantity ?? line.quantity,
                amount: figures(line, quotedLine(line)).total,
              }))}
            />

            <div className="mt-6">
              <h3 className="mb-2 border-b border-[#f3f3f3] pb-2 text-[12px] font-medium text-[#474747] dark:border-[#17304a] dark:text-slate-300">Payment Terms:</h3>
              {terms.payment_term_type ? (
                <ul className="space-y-1 text-[12px]">
                  {previewInstalments(terms, payableTotal).map((row) => (
                    <li key={row.label} className="flex items-baseline justify-between gap-3">
                      <span className="text-[#777777] dark:text-slate-400">{row.pct}% {row.label}</span>
                      <span className="shrink-0 font-medium tabular-nums text-[#141414] dark:text-white">{money(row.amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12px] text-slate-400">Choose the payment terms.</p>
              )}
            </div>

            <div className="mt-6">
              <h3 className="mb-3 flex items-center gap-2 border-b border-[#f3f3f3] pb-2 text-[14px] font-medium text-[#474747] dark:border-[#17304a] dark:text-white">
                <FiFile size={15} /> Attached Documents
              </h3>
              <Dropzone uploading={uploading} onFiles={attach} />
              {sentFiles.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {sentFiles.map((file, i) => (
                    <li key={`${file.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-[#f6f6f6] px-3 py-2 text-[12px] dark:bg-[#0b2034]">
                      <FiFile className="shrink-0 text-rose-500" size={13} />
                      <span className="min-w-0 flex-1 truncate">{file.name}</span>
                      {!vendorKeys.has(file.key) && (
                        <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((c) => c.filter((f) => f !== file))} className="shrink-0 rounded p-0.5 text-slate-500 hover:text-rose-600">
                          <FiX size={13} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </FormCard>
        </div>
      </div>
    </div>
  );
}
