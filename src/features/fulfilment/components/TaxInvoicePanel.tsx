"use client";

/**
 * The tax invoice of an order, on the accounts and logistics desks.
 *
 * Accounts (once production mark the order ready) see the form, filled
 * from the latest proforma invoice: the reference, payment terms, buyer's
 * order and destination are there already; they add how it is dispatched
 * and the motor vehicle number, and generate it. The goods, rates and
 * taxes are the PI's, with the serials production issued under each line.
 * At or above ₹50,000 the e-way bill follows: generated from here when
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
/* The invoice form's own fields: a touch larger, as it is the desk's main job. */
const FIELD =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#233353] focus:ring-2 focus:ring-[#233353]/10 dark:border-[#17304a] dark:bg-[#071929] dark:text-white";
const SECTION = "text-[12px] font-semibold text-[#233353] dark:text-sky-300";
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
        /* Fit to width, no page-thumbnail rail: the invoice reads top to bottom. */
        <iframe
          title={title}
          src={`${url}#view=FitH&navpanes=0&pagemode=none`}
          className="h-[78vh] w-full rounded-lg border border-slate-200 bg-slate-100 dark:border-[#17304a]"
        />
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
/* What Accounts enter; everything else is the PI's (shown, not typed). */
type Entry = { buyer_order_no: string; buyer_order_date: string; vehicle_number: string };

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
  const [values, setValues] = useState<Entry>({
    buyer_order_no: draft.buyer_order_no || "",
    buyer_order_date: draft.buyer_order_date || "",
    vehicle_number: draft.vehicle_number || "",
  });
  const [ship, setShip] = useState<InvoiceAddress>(draft.ship_to || {});
  /* The ship-to is shown as the PI (or order) has it; changing it is a
     separate step, for those allowed to. */
  const [editingShip, setEditingShip] = useState(false);
  const [company, setCompany] = useState(form.company_id || "");
  const [saving, setSaving] = useState(false);

  const missing = [
    ...(!form.company_id && !company ? ["Selling company"] : []),
    ...(!values.vehicle_number.trim() ? ["Motor Vehicle No."] : []),
  ];

  const generate = async () => {
    if (missing.length) return addToast(`Fill in ${missing.join(", ")}.`, "error");
    setSaving(true);
    try {
      // Only what Accounts entered; the server takes the rest from the PI.
      const answer = await generateTaxInvoiceApi(orderId, {
        buyer_order_no: values.buyer_order_no,
        buyer_order_date: values.buyer_order_date || null,
        vehicle_number: values.vehicle_number,
        ...(form.can_edit_ship_to && editingShip ? { ship_to: ship } : {}),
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

  const set = (key: keyof Entry, value: string) =>
    setValues((v) => ({ ...v, [key]: key === "vehicle_number" ? value.toUpperCase().replace(/\s+/g, "") : value }));

  /* The voucher as the PI gives it, in the order it prints. */
  const fromPi: [string, string][] = [
    ["Mode/Terms of Payment", draft.mode_of_payment],
    ["Reference No. & Date", draft.reference],
    ["Other References", draft.other_references],
    ["Dispatched through", draft.dispatched_through],
    ["Destination", draft.destination],
  ];

  return (
    <div className="space-y-5">
      <p className="text-[12px] leading-relaxed text-[#666666] dark:text-slate-400">
        Everything comes from <span className="font-semibold text-slate-800 dark:text-slate-100">{draft.pi_number || "the proforma invoice"}</span>:
        the seller, payment terms, addresses, goods, rates, taxes and terms. Add the buyer&apos;s order and the vehicle,
        then generate it.
      </p>

      {!form.company_id && (
        <label className="block">
          <span className={LABEL}>Selling company <span className="text-rose-500">*</span></span>
          <select className={FIELD} value={company} required onChange={(e) => setCompany(e.target.value)}>
            <option value="">Choose which of our companies is selling</option>
            {(form.companies || []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-[#777777] dark:text-slate-400">
            No company carries the GSTIN printed on the PI, so choose the one whose invoice number series this takes.
          </span>
        </label>
      )}

      {/* From the PI: shown, not typed */}
      <section className="rounded-xl border border-slate-200 dark:border-[#17304a]">
        <h4 className={`${SECTION} border-b border-slate-100 px-3 py-2 dark:border-[#17304a]`}>
          From {draft.pi_number || "the PI"}
        </h4>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 p-3 sm:grid-cols-2">
          {fromPi.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[11px] text-[#777777] dark:text-slate-400">{label}</dt>
              <dd className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* What Accounts add */}
      <section className="space-y-3">
        <h4 className={SECTION}>Add for this invoice</h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={LABEL}>Buyer&apos;s Order No.</span>
            <input
              className={FIELD}
              maxLength={100}
              value={values.buyer_order_no}
              placeholder="The customer's PO number"
              onChange={(e) => set("buyer_order_no", e.target.value)}
            />
          </label>
          <label className="block">
            <span className={LABEL}>Buyer&apos;s Order Date</span>
            <input
              type="date"
              className={FIELD}
              value={values.buyer_order_date}
              onChange={(e) => set("buyer_order_date", e.target.value)}
            />
          </label>
          <label className="block">
            <span className={LABEL}>
              Motor Vehicle No. <span className="text-rose-500">*</span>
            </span>
            <input
              className={`${FIELD} uppercase`}
              maxLength={30}
              required
              value={values.vehicle_number}
              placeholder="e.g. UP14JT1003"
              onChange={(e) => set("vehicle_number", e.target.value)}
            />
          </label>
        </div>
      </section>

      {/* Parties */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-3 dark:border-[#17304a]">
          <p className={LABEL}>Buyer (Bill to)</p>
          <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{draft.party || "—"}</p>
          <p className="mt-0.5 text-[12px] text-[#777777] dark:text-slate-400">
            {addressText(draft.bill_to) || "No address on the PI or the order"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3 dark:border-[#17304a]">
          <p className={`${LABEL} flex items-center justify-between gap-2`}>
            <span>Consignee (Ship to)</span>
            {form.can_edit_ship_to && (
              <button
                type="button"
                onClick={() => {
                  if (editingShip) setShip(draft.ship_to || {});
                  setEditingShip((v) => !v);
                }}
                className="rounded px-1 font-semibold text-[#233353] hover:underline dark:text-sky-300"
              >
                {editingShip ? "Keep the PI's" : "Change"}
              </button>
            )}
          </p>
          {form.can_edit_ship_to && editingShip ? (
            <div className="grid grid-cols-2 gap-2">
              {(["street", "city", "state", "pin"] as const).map((k) => (
                <input
                  key={k}
                  aria-label={`Ship to ${k === "pin" ? "pincode" : k}`}
                  className={`${INPUT} ${k === "street" ? "col-span-2" : ""}`}
                  placeholder={k === "pin" ? "Pincode" : k[0].toUpperCase() + k.slice(1)}
                  value={ship[k] || ""}
                  onChange={(e) => setShip((s) => ({ ...s, [k]: e.target.value }))}
                />
              ))}
            </div>
          ) : (
            <>
              <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{draft.party || "—"}</p>
              <p className="mt-0.5 text-[12px] text-[#777777] dark:text-slate-400">
                {addressText(draft.ship_to) || "No address on the PI or the order"}
              </p>
            </>
          )}
        </div>
      </section>

      <Goods items={draft.items} />
      <Terms terms={draft.terms} />

      {/* Total and the one action */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-[#17304a] dark:bg-[#071929]">
        <div>
          <p className="text-[11px] text-[#777777] dark:text-slate-400">Invoice total</p>
          <p className="text-[18px] font-semibold tabular-nums text-slate-900 dark:text-white">{money(draft.grand_total)}</p>
          {draft.needs_eway_bill && (
            <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">
              ₹50,000 or more: an e-way bill is needed before dispatch.
            </p>
          )}
        </div>
        {form.can_raise === false ? (
          <p className="text-[12px] text-amber-700 dark:text-amber-400">
            Raising tax invoices is not ticked for your role in Roles &amp; Access.
          </p>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={generate}
            title={missing.length ? `Fill in ${missing.join(", ")}.` : undefined}
            className={`${BUTTON} h-10 justify-center bg-[#243454] hover:bg-[#18243a] sm:w-auto`}
          >
            {saving ? <CgSpinner className="animate-spin" size={13} /> : <FiFileText size={13} />}
            {saving ? "Generating..." : "Generate Tax Invoice"}
          </button>
        )}
      </div>
    </div>
  );
}

/* The PI's terms & conditions, carried onto the tax invoice. */
function Terms({ terms }: { terms?: string[] }) {
  if (!terms || terms.length === 0) return null;
  return (
    <div>
      <p className={LABEL}>Terms &amp; Conditions</p>
      <ol className="list-decimal space-y-1 rounded-xl border border-slate-200 py-2.5 pl-8 pr-3 text-[12px] leading-relaxed text-slate-700 dark:border-[#17304a] dark:text-slate-200">
        {terms.map((term, i) => (
          <li key={i}>{term}</li>
        ))}
      </ol>
    </div>
  );
}

function Goods({ items }: { items: { product?: string; model?: string | null; qty?: number; serials?: string[] }[] }) {
  return (
    <div>
      <p className={LABEL}>Goods</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-[#17304a] dark:border-[#17304a]">
        {items.map((item, i) => (
          <li key={i} className="px-3 py-2.5 text-[12px]">
            <span className="font-semibold text-slate-800 dark:text-slate-100">{item.product || "—"}</span>
            <span className="ml-2 text-[#777777]">{item.qty ?? ""} Nos</span>
            {(item.serials || []).length > 0 ? (
              <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#777777]">Serial No.</span>
                {(item.serials || []).map((serial) => (
                  <span
                    key={serial}
                    className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-[#0d2336] dark:text-slate-200"
                  >
                    {serial}
                  </span>
                ))}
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
      <Terms terms={invoice.terms} />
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
        E-way Bill {invoice.needs_eway_bill ? <span className="text-rose-500">*</span> : <span className="font-normal text-[#777777]">(optional below ₹50,000)</span>}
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
