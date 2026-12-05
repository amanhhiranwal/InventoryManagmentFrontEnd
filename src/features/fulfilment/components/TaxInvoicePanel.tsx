"use client";

/**
 * The tax invoice of an order, on the accounts and logistics desks.
 *
 * Accounts (once production mark the order ready) see the form, filled
 * from the latest proforma invoice: the reference, payment terms, buyer's
 * order and destination are there already; they add how it is dispatched
 * and the motor vehicle number, and generate it. The goods, rates and
 * taxes are the PI's, with the serials production issued under each line.
 * At or above Rs 50,000 the e-way bill follows: generated from here when
 * the server has the e-way bill API set up, or entered from the portal.
 *
 * Logistics see the same invoice, read-only, to preview and download.
 */

import { useCallback, useEffect, useState } from "react";
import { CgSpinner } from "react-icons/cg";
import { FiEye, FiFileText, FiTruck } from "react-icons/fi";

import Modal from "@/components/ui/Modal";
import { money } from "@/features/fulfilment/api/fulfilment.api";
import {
  EwaySettings,
  EwayTransport,
  InvoiceAddress,
  TaxInvoice,
  TaxInvoiceDraft,
  TaxInvoiceFields,
  TaxInvoiceForm,
  downloadEwayBillPdfApi,
  downloadTaxInvoicePdfApi,
  generateEwayBillApi,
  generateTaxInvoiceApi,
  getEwaySettingsApi,
  getTaxInvoiceFormApi,
  pdfUrlApi,
  recordEwayBillApi,
} from "@/features/fulfilment/api/taxInvoice.api";
import { Line, Panel } from "@/features/fulfilment/components/DeskPanels";
import DownloadButton from "@/features/fulfilment/components/DownloadButton";
import { useUIStore } from "@/lib/store/ui.store";

const INPUT =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-slate-700 outline-none focus:border-[#233353] disabled:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-white";
const LABEL = "mb-1 block text-[10px] font-semibold text-slate-600 dark:text-slate-400";
const BUTTON =
  "flex h-9 items-center gap-1.5 rounded-lg px-4 text-[12px] font-semibold text-white disabled:opacity-50";

const errorOf = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

const addressText = (a?: InvoiceAddress | null) =>
  a ? [a.street, a.city, a.state, a.pin || a.zipCode].filter(Boolean).join(", ") : "";

/* ------------------------------------------------------------------ */
/* A server-drawn PDF in a dialog: the same file the download saves.   */
/* ------------------------------------------------------------------ */
function PdfPreview({ title, path, onClose }: { title: string; path: string | null; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!path) return;
    let made: string | null = null;
    let live = true;
    pdfUrlApi(path)
      .then((u) => {
        made = u;
        if (live) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch((err) => live && setFailed(errorOf(err, "The PDF could not be opened.")));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
      setFailed(null);
    };
  }, [path]);

  return (
    <Modal isOpen={path !== null} onClose={onClose} title={title} size="xl">
      {failed ? (
        <p role="alert" className="text-[12px] text-rose-600">{failed}</p>
      ) : url ? (
        <iframe title={title} src={url} className="h-[75vh] w-full rounded-lg border border-slate-200 dark:border-[#17304a]" />
      ) : (
        <p className="flex items-center gap-2 text-[12px] text-slate-500">
          <CgSpinner className="animate-spin" /> Drawing the PDF...
        </p>
      )}
    </Modal>
  );
}

function PreviewButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200"
    >
      <FiEye size={13} /> Preview
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* The panel                                                            */
/* ------------------------------------------------------------------ */
export default function TaxInvoicePanel({
  orderId,
  editable,
  onChange,
}: {
  orderId: number;
  /** Accounts: may raise the invoice and its e-way bill. */
  editable: boolean;
  /** Told whenever the invoice changes, so the desk can unlock its button. */
  onChange?: (invoice: TaxInvoice | null) => void;
}) {
  const [form, setForm] = useState<TaxInvoiceForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; path: string } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const answer = await getTaxInvoiceFormApi(orderId);
      setForm(answer);
      onChange?.(answer.invoice);
    } catch (err) {
      setError(errorOf(err, "Could not load the tax invoice."));
    }
  }, [orderId, onChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const done = (invoice: TaxInvoice) => {
    setForm((f) => (f ? { ...f, invoice } : f));
    onChange?.(invoice);
  };

  let body;
  if (error) body = <p role="alert" className="text-[12px] text-rose-600">{error}</p>;
  else if (!form) body = <p className="text-[11px] text-slate-400">Loading the tax invoice...</p>;
  else if (form.invoice)
    body = (
      <InvoiceView
        invoice={form.invoice}
        editable={editable}
        onPreview={(title, path) => setPreview({ title, path })}
        onSaved={done}
      />
    );
  else if (editable && form.draft) body = <InvoiceForm form={form} draft={form.draft} orderId={orderId} onSaved={done} />;
  else
    body = (
      <p className="text-[11px] text-[#777777] dark:text-slate-400">
        No tax invoice yet. Accounts raise it once production mark the order ready.
      </p>
    );

  return (
    <>
      <Panel title="Tax Invoice" icon={<FiFileText size={14} />}>{body}</Panel>
      <PdfPreview title={preview?.title || ""} path={preview?.path || null} onClose={() => setPreview(null)} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Raising it                                                          */
/* ------------------------------------------------------------------ */
const FIELDS: { key: keyof TaxInvoiceFields; label: string; required?: boolean; placeholder?: string; type?: string }[] = [
  { key: "mode_of_payment", label: "Mode/Terms of Payment", required: true, placeholder: "e.g. E-Banking, 30% Advance" },
  { key: "reference", label: "Reference No. & Date", required: true },
  { key: "buyer_order_no", label: "Buyer's Order No." },
  { key: "buyer_order_date", label: "Buyer's Order Date", type: "date" },
  { key: "other_references", label: "Other References" },
  { key: "dispatched_through", label: "Dispatched through", required: true, placeholder: "e.g. By Road" },
  { key: "destination", label: "Destination", required: true },
  { key: "vehicle_number", label: "Motor Vehicle No.", required: true, placeholder: "e.g. UP14JT1003" },
  { key: "terms_of_delivery", label: "Terms of Delivery" },
];

function InvoiceForm({
  form,
  draft,
  orderId,
  onSaved,
}: {
  form: TaxInvoiceForm;
  draft: TaxInvoiceDraft;
  orderId: number;
  onSaved: (invoice: TaxInvoice) => void;
}) {
  const { addToast } = useUIStore();
  const [values, setValues] = useState<TaxInvoiceFields>({
    mode_of_payment: draft.mode_of_payment || "",
    reference: draft.reference || "",
    buyer_order_no: draft.buyer_order_no || "",
    buyer_order_date: draft.buyer_order_date || "",
    other_references: draft.other_references || "",
    dispatched_through: draft.dispatched_through || "",
    destination: draft.destination || "",
    terms_of_delivery: draft.terms_of_delivery || "",
    vehicle_number: draft.vehicle_number || "",
  });
  const [ship, setShip] = useState<InvoiceAddress>(draft.ship_to || {});
  const [company, setCompany] = useState(form.company_id || "");
  const [saving, setSaving] = useState(false);

  const missing = FIELDS.filter((f) => f.required && !String(values[f.key] || "").trim()).map((f) => f.label);
  if (!form.company_id && !company) missing.unshift("Invoicing company");

  const generate = async () => {
    if (missing.length) return addToast(`Fill in ${missing.join(", ")}.`, "error");
    setSaving(true);
    try {
      const answer = await generateTaxInvoiceApi(orderId, {
        ...values,
        buyer_order_date: values.buyer_order_date || null,
        ...(form.can_edit_ship_to ? { ship_to: ship } : {}),
        ...(form.company_id ? {} : { company_id: company }),
      });
      addToast(answer.message, "success");
      onSaved(answer.data);
    } catch (err) {
      addToast(errorOf(err, "The tax invoice could not be generated."), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-[11px] text-[#777777] dark:text-slate-400">
        Filled from {draft.pi_number || "the proforma invoice"}. Complete the starred fields and generate it; the goods,
        rates and taxes are the PI&apos;s, with the serials production issued.
      </p>

      {!form.company_id && (
        <label className="block">
          <span className={LABEL}>Invoicing company <span className="text-rose-500">*</span></span>
          <select className={INPUT} value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="">Choose the company raising it</option>
            {(form.companies || []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className={LABEL}>
              {f.label} {f.required && <span className="text-rose-500">*</span>}
            </span>
            <input
              type={f.type || "text"}
              className={`${INPUT} ${f.key === "vehicle_number" ? "uppercase" : ""}`}
              value={String(values[f.key] || "")}
              placeholder={f.placeholder}
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  [f.key]: f.key === "vehicle_number" ? e.target.value.toUpperCase() : e.target.value,
                }))
              }
            />
          </label>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <p className={LABEL}>Buyer (Bill to)</p>
          <p className="text-[12px] text-slate-700 dark:text-slate-200">{draft.party || "—"}</p>
          <p className="text-[11px] text-[#777777]">{addressText(draft.bill_to) || "No address on the PI"}</p>
        </div>
        <div>
          <p className={LABEL}>Consignee (Ship to)</p>
          {form.can_edit_ship_to ? (
            <div className="grid grid-cols-2 gap-2">
              {(["street", "city", "state", "pin"] as const).map((k) => (
                <input
                  key={k}
                  aria-label={`Ship to ${k}`}
                  className={`${INPUT} ${k === "street" ? "col-span-2" : ""}`}
                  placeholder={k === "pin" ? "Pincode" : k[0].toUpperCase() + k.slice(1)}
                  value={ship[k] || ""}
                  onChange={(e) => setShip((s) => ({ ...s, [k]: e.target.value }))}
                />
              ))}
            </div>
          ) : (
            <>
              <p className="text-[12px] text-slate-700 dark:text-slate-200">{draft.party || "—"}</p>
              <p className="text-[11px] text-[#777777]">{addressText(draft.ship_to) || "No address on the PI"}</p>
            </>
          )}
        </div>
      </div>

      <Goods items={draft.items} />

      <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-[#17304a]">
        <p className="text-[12px] text-slate-700 dark:text-slate-200">
          <span className="font-semibold">Total {money(draft.grand_total)}</span>
          {draft.needs_eway_bill && (
            <span className="ml-2 text-[11px] text-amber-700">Rs 50,000 or more: an e-way bill is needed before dispatch.</span>
          )}
        </p>
        <button
          type="button"
          disabled={saving}
          onClick={generate}
          title={missing.length ? `Fill in ${missing.join(", ")}.` : undefined}
          className={`${BUTTON} bg-[#243454] hover:bg-[#18243a]`}
        >
          {saving ? <CgSpinner className="animate-spin" size={13} /> : <FiFileText size={13} />}
          {saving ? "Generating..." : "Generate Tax Invoice"}
        </button>
      </div>
    </div>
  );
}

function Goods({ items }: { items: { product?: string; model?: string | null; qty?: number; serials?: string[] }[] }) {
  return (
    <div>
      <p className={LABEL}>Goods</p>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100 dark:divide-[#17304a] dark:border-[#17304a]">
        {items.map((item, i) => (
          <li key={i} className="px-3 py-2 text-[12px]">
            <span className="font-medium text-slate-800 dark:text-slate-100">{item.product || "—"}</span>
            <span className="ml-2 text-[#777777]">{item.qty ?? ""} Nos</span>
            {(item.serials || []).length > 0 ? (
              <span className="mt-1 block font-mono text-[11px] text-[#555555] dark:text-slate-300">
                Serial No: {(item.serials || []).join(", ")}
              </span>
            ) : (
              <span className="mt-1 block text-[11px] text-slate-400">No serials issued for this line</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Raised: preview, download, and the e-way bill                        */
/* ------------------------------------------------------------------ */
function InvoiceView({
  invoice,
  editable,
  onPreview,
  onSaved,
}: {
  invoice: TaxInvoice;
  editable: boolean;
  onPreview: (title: string, path: string) => void;
  onSaved: (invoice: TaxInvoice) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <PreviewButton onClick={() => onPreview(`Tax Invoice ${invoice.invoice_number}`, `/api/v1/tax-invoices/${invoice.id}/pdf`)} />
        <DownloadButton label={`Download Tax Invoice (${invoice.invoice_number})`} download={() => downloadTaxInvoicePdfApi(invoice)} />
      </div>
      <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        <div>
          <Line label="Invoice No." value={invoice.invoice_number} />
          <Line label="Dated" value={invoice.invoice_date || "—"} />
          <Line label="Total" value={money(invoice.grand_total)} />
          <Line label="Reference" value={invoice.reference || "—"} />
        </div>
        <div>
          <Line label="Payment" value={invoice.mode_of_payment || "—"} />
          <Line label="Dispatched through" value={invoice.dispatched_through || "—"} />
          <Line label="Destination" value={invoice.destination || "—"} />
          <Line label="Motor Vehicle No." value={invoice.vehicle_number || "—"} />
        </div>
      </div>
      <Goods items={invoice.items} />
      <EwayBill invoice={invoice} editable={editable} onPreview={onPreview} onSaved={onSaved} />
    </div>
  );
}

const EMPTY_TRANSPORT: EwayTransport = {
  transport_mode: "1", distance_km: "", vehicle_number: "", transporter_id: "", transporter_name: "",
  transport_doc_no: "", transport_doc_date: "",
};

function EwayBill({
  invoice,
  editable,
  onPreview,
  onSaved,
}: {
  invoice: TaxInvoice;
  editable: boolean;
  onPreview: (title: string, path: string) => void;
  onSaved: (invoice: TaxInvoice) => void;
}) {
  const { addToast } = useUIStore();
  const [settings, setSettings] = useState<EwaySettings | null>(null);
  const [transport, setTransport] = useState<EwayTransport>({ ...EMPTY_TRANSPORT, vehicle_number: invoice.vehicle_number || "" });
  const [manual, setManual] = useState({ eway_bill_no: "", eway_bill_date: "", eway_valid_upto: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!editable || invoice.eway_bill_no) return;
    getEwaySettingsApi()
      .then(setSettings)
      .catch((err) => addToast(errorOf(err, "Could not read the e-way bill settings."), "error"));
  }, [editable, invoice.eway_bill_no, addToast]);

  if (invoice.eway_bill_no) {
    const d = invoice.eway_details || {};
    return (
      <div className="rounded-lg bg-emerald-50/60 p-3 dark:bg-emerald-950/20">
        <p className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-emerald-800 dark:text-emerald-300">
          <FiTruck size={13} /> E-way bill {invoice.eway_bill_no}
          <span className="font-normal text-[11px] text-[#777777]">
            {invoice.eway_status === "MANUAL" ? "entered from the portal" : "generated"}
          </span>
        </p>
        <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          <Line label="Generated" value={invoice.eway_bill_date?.replace("T", " ").slice(0, 16) || "—"} />
          <Line label="Valid until" value={invoice.eway_valid_upto?.replace("T", " ").slice(0, 16) || "—"} />
          <Line label="Vehicle" value={String(d.vehicle_number || invoice.vehicle_number || "—")} />
          <Line label="Transporter ID" value={String(d.transporter_id || "—")} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <PreviewButton onClick={() => onPreview(`E-way Bill ${invoice.eway_bill_no}`, `/api/v1/tax-invoices/${invoice.id}/eway-bill/pdf`)} />
          <DownloadButton label="Download E-way Bill" download={() => downloadEwayBillPdfApi(invoice)} />
        </div>
      </div>
    );
  }

  if (!editable) {
    return invoice.needs_eway_bill ? (
      <p className="text-[11px] text-amber-700">The e-way bill is not raised yet: accounts generate it before dispatch.</p>
    ) : null;
  }

  const set = (patch: Partial<EwayTransport>) => setTransport((t) => ({ ...t, ...patch }));

  const generate = async () => {
    setBusy(true);
    try {
      const answer = await generateEwayBillApi(invoice.id, transport);
      addToast(answer.message, "success");
      onSaved(answer.data);
    } catch (err) {
      addToast(errorOf(err, "The e-way bill could not be generated."), "error");
    } finally {
      setBusy(false);
    }
  };

  const record = async () => {
    setBusy(true);
    try {
      const answer = await recordEwayBillApi(invoice.id, { ...transport, ...manual });
      addToast(answer.message, "success");
      onSaved(answer.data);
    } catch (err) {
      addToast(errorOf(err, "The e-way bill could not be recorded."), "error");
    } finally {
      setBusy(false);
    }
  };

  const modes = settings?.transport_modes || { "1": "Road", "2": "Rail", "3": "Air", "4": "Ship" };

  return (
    <div className="space-y-3 rounded-lg border border-dashed border-slate-200 p-3 dark:border-[#17304a]">
      <p className="text-[12px] font-semibold text-slate-800 dark:text-slate-100">
        E-way Bill {invoice.needs_eway_bill ? <span className="text-rose-500">*</span> : <span className="font-normal text-[#777777]">(optional below Rs 50,000)</span>}
      </p>
      {invoice.eway_error && <p role="alert" className="text-[11px] text-rose-600">Last attempt: {invoice.eway_error}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={LABEL}>Transport mode</span>
          <select className={INPUT} value={transport.transport_mode} onChange={(e) => set({ transport_mode: e.target.value })}>
            {Object.entries(modes).map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Approx distance (km)</span>
          <input type="number" min="0" max="4000" inputMode="numeric" className={INPUT} value={transport.distance_km}
                 placeholder="0 lets the portal work it out" onChange={(e) => set({ distance_km: e.target.value })} />
        </label>
        <label className="block">
          <span className={LABEL}>Vehicle No.</span>
          <input className={`${INPUT} uppercase`} value={transport.vehicle_number}
                 onChange={(e) => set({ vehicle_number: e.target.value.toUpperCase() })} />
        </label>
        <label className="block">
          <span className={LABEL}>Transporter ID</span>
          <input className={`${INPUT} uppercase`} value={transport.transporter_id} placeholder="15-character GSTIN"
                 onChange={(e) => set({ transporter_id: e.target.value.toUpperCase() })} />
        </label>
        <label className="block">
          <span className={LABEL}>Transporter name</span>
          <input className={INPUT} value={transport.transporter_name} onChange={(e) => set({ transporter_name: e.target.value })} />
        </label>
        {transport.transport_mode !== "1" && (
          <>
            <label className="block">
              <span className={LABEL}>Transport doc no.</span>
              <input className={INPUT} value={transport.transport_doc_no} onChange={(e) => set({ transport_doc_no: e.target.value })} />
            </label>
            <label className="block">
              <span className={LABEL}>Transport doc date</span>
              <input type="date" className={INPUT} value={transport.transport_doc_date}
                     onChange={(e) => set({ transport_doc_date: e.target.value })} />
            </label>
          </>
        )}
      </div>

      {settings?.can_generate ? (
        <div className="flex justify-end">
          <button type="button" disabled={busy} onClick={generate} className={`${BUTTON} bg-[#243454] hover:bg-[#18243a]`}>
            {busy ? <CgSpinner className="animate-spin" size={13} /> : <FiTruck size={13} />}
            {busy ? "Generating..." : "Generate E-way Bill"}
          </button>
        </div>
      ) : (
        <p className="text-[11px] text-[#777777] dark:text-slate-400">
          The e-way bill API is not connected yet. Generate it on ewaybillgst.gov.in with these details, then enter it below.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3 dark:border-[#17304a]">
        <label className="block">
          <span className={LABEL}>E-way bill no. (from the portal)</span>
          <input inputMode="numeric" className={INPUT} value={manual.eway_bill_no} placeholder="12 digits"
                 onChange={(e) => setManual((m) => ({ ...m, eway_bill_no: e.target.value }))} />
        </label>
        <label className="block">
          <span className={LABEL}>Generated on</span>
          <input type="datetime-local" className={INPUT} value={manual.eway_bill_date}
                 onChange={(e) => setManual((m) => ({ ...m, eway_bill_date: e.target.value }))} />
        </label>
        <label className="block">
          <span className={LABEL}>Valid until</span>
          <input type="datetime-local" className={INPUT} value={manual.eway_valid_upto}
                 onChange={(e) => setManual((m) => ({ ...m, eway_valid_upto: e.target.value }))} />
        </label>
      </div>
      <div className="flex justify-end">
        <button type="button" disabled={busy || !manual.eway_bill_no} onClick={record}
                className={`${BUTTON} bg-slate-700 hover:bg-slate-800`}>
          Save E-way Bill
        </button>
      </div>
    </div>
  );
}
