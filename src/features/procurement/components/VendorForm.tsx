"use client";

/* The vendor master form, laid out as the design's Create Vendor: Vendor
 * Details (GST Number or Aadhaar, by the registration, and PAN), Address
 * Information, Primary Contact and Banking Details, with our Commercial Terms
 * after them and the documents beside. Used
 * for a new vendor and for editing one. Vendors are entered by the
 * procurement team; there is no vendor self-service. Formats (mobile, email,
 * PIN, GSTIN, PAN, IFSC) and the fields needed to create a vendor are checked
 * again on the server, and changing bank or GST details there sends the vendor
 * back through verification. */

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { FiCheckCircle, FiCreditCard, FiFile, FiFileText, FiMapPin, FiTruck, FiUpload, FiUser, FiX } from "react-icons/fi";

import { FormCard, FormSectionBlock } from "@/components/crm/FormCard";
import FormPageHeader, { CancelButton, DraftButton, SubmitButton } from "@/components/crm/FormPageHeader";
import { AttachmentList, DocumentSlot } from "@/features/attachments/AttachmentList";
import { ATTACHMENT_ACCEPT, uploadAttachment, uploadAttachments, type StoredAttachment } from "@/features/attachments/attachments.api";
import Dropzone from "@/features/attachments/Dropzone";
import { toDateInput } from "@/lib/datetime";
import { aadhaarError, gstinError } from "@/lib/fieldChecks";
import { COUNTRIES, DIAL_CODES, splitMobile } from "@/lib/regions";
import { useUIStore } from "@/lib/store/ui.store";

import {
  errorDetail,
  getProductCategoriesApi,
  lookupIfscApi,
  saveVendorApi,
  verifyGstinApi,
  type GstinCheck,
  type IfscBranch,
  type Vendor,
} from "../api/procurement.api";
import PaymentTermsFields, { EMPTY_TERMS, termsPayload, termsProblem, type TermsValue } from "./PaymentTerms";

const LABEL = "mb-1.5 block";
const FIELD =
  "w-full rounded-lg border bg-white px-3 outline-none focus:border-[#233353] aria-[invalid=true]:!border-rose-500 dark:bg-[#071929]";
const AREA = "w-full rounded-lg border px-3 py-2 outline-none focus:border-[#233353]";
const SIDE_BUTTON =
  "shrink-0 rounded-lg border border-slate-200 px-3 text-[12px] font-medium text-[#233353] hover:bg-slate-50 disabled:opacity-50 dark:border-[#17304a] dark:text-sky-300";
const GRID = "grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2";
const EMPTY_SLOT =
  "flex h-[39px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#d1d1d1] text-[12px] text-[#777777] hover:border-[#233353] dark:border-[#17304a] dark:text-slate-400";
const FILLED_SLOT = "flex h-[39px] w-full items-center gap-2 rounded-lg bg-slate-50 px-3 text-[11px] dark:bg-[#0b2034]";

/** An IFSC: four letters for the bank, a 0, then six for the branch. The
    server checks the same (vendors.IFSC). */
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** The bank details the IFSC lookup fills in. */
const LOOKUP_FIELDS = ["bank_name", "branch", "bank_address", "micr", "bank_pin"] as const;
type LookupField = (typeof LOOKUP_FIELDS)[number];

/** The lookup's answer as form values. The bank address takes the city
    and state too when the branch's own address does not already say them. */
const fromLookup = (found: IfscBranch): Record<LookupField, string> => {
  const address = found.address.trim();
  const upper = address.toUpperCase();
  const extra = [found.city, found.state].filter((part) => part && !upper.includes(part.toUpperCase()));
  return {
    bank_name: found.bank,
    branch: found.branch,
    bank_address: [address, ...extra].filter(Boolean).join(", "),
    micr: /^\d{9}$/.test(found.micr) ? found.micr : "",
    bank_pin: address.match(/\b[1-9]\d{5}\b/)?.[0] || "",
  };
};

/* The choices; the server holds the same lists (vendors.py, VENDOR_TYPES). */
const choices = (values: string[]) => values.map((value) => ({ value, label: value }));
const VENDOR_TYPES = [
  ...choices(["Distributor", "Manufacturer", "Supplier", "Service Provider", "Contractor", "Dealer"]),
  { value: "Other", label: "Others" },
];
const CONSTITUTIONS = choices(["Proprietorship", "Partnership", "LLP", "Pvt Ltd", "Public Ltd"]);
const REGISTRATION_TYPES = choices(["Registered", "Un-registered"]);
/** A vendor's bank account: current, cash credit or overdraft. */
const ACCOUNT_TYPES = [
  { value: "Current", label: "Current" },
  { value: "CC", label: "CC (Cash Credit)" },
  { value: "OD", label: "OD (Overdraft)" },
];

type Docs = Vendor["documents"];
type SingleDoc = "gst" | "pan" | "aadhaar" | "bank" | "msme";

const TEXT_FIELDS = [
  "name", "vendor_type", "vendor_type_other", "constitution", "trade_name", "established_on", "registration_type",
  "contact_person", "designation", "mobile", "email", "address", "city", "state", "country", "pin_code", "gstin", "pan", "aadhaar",
  "bank_name", "account_holder", "account_number", "ifsc", "branch", "bank_address", "account_type", "micr", "bank_pin",
  "cheque_number", "website", "coi_number", "registration_no", "payment_terms", "credit_days", "freight_terms",
  "lead_time_days", "warranty_terms", "remarks",
] as const;
type TextKey = (typeof TEXT_FIELDS)[number] | "mobile_dial_code" | "brands";

type Form = Record<TextKey, string> & { product_categories: string[] };

/** What the design marks as required, in the order of the form. Asked for when
    a new vendor is created (sent for verification), not for a draft or an
    edit; the server asks the same (vendors.REQUIRED_TO_CREATE). */
const REQUIRED: { key: TextKey; label: string }[] = [
  { key: "vendor_type", label: "Vendor Type" },
  { key: "vendor_type_other", label: "the type you mean by Others" },
  { key: "name", label: "Vendor Name" },
  { key: "constitution", label: "Constitution" },
  { key: "established_on", label: "Year of establishment" },
  { key: "registration_type", label: "Registration" },
  { key: "address", label: "Street Address" },
  { key: "state", label: "State" },
  { key: "city", label: "City" },
  { key: "country", label: "Country" },
  { key: "pin_code", label: "PIN / ZIP Code" },
  { key: "contact_person", label: "Full Name" },
  { key: "designation", label: "Designation" },
  { key: "mobile", label: "Mobile Number" },
  { key: "email", label: "Email Address" },
  { key: "account_holder", label: "Beneficiary Account Name" },
  { key: "bank_name", label: "Bank Name" },
  { key: "branch", label: "Branch Name" },
  { key: "account_number", label: "Account Number" },
  { key: "account_type", label: "Account Type" },
  { key: "ifsc", label: "IFSC Code" },
  { key: "bank_pin", label: "Bank PIN Code" },
  { key: "cheque_number", label: "Cancelled Cheque" },
];

/** The tax identity each registration is created with. */
const TAX_REQUIRED: Record<string, { key: TextKey; label: string }[]> = {
  Registered: [{ key: "gstin", label: "GST Number" }, { key: "pan", label: "PAN" }],
  "Un-registered": [{ key: "aadhaar", label: "Aadhaar" }, { key: "pan", label: "PAN" }],
};

const fromVendor = (v?: Vendor | null): Form => {
  const form = {} as Form;
  TEXT_FIELDS.forEach((key) => {
    const value = v?.[key as keyof Vendor];
    form[key] = value === null || value === undefined ? "" : String(value);
  });
  const mobile = splitMobile(v?.mobile);
  form.mobile = mobile.number;
  form.mobile_dial_code = mobile.dial;
  if (!v) form.country = "India";
  form.product_categories = [...(v?.product_categories || [])];
  form.brands = (v?.brands || []).join(", ");
  return form;
};

const list = (value: string) => value.split(",").map((s) => s.trim()).filter(Boolean);

function DocSlot({ label, file, onChange }: { label: string; file?: StoredAttachment; onChange: (f?: StoredAttachment) => void }) {
  const { addToast } = useUIStore();
  const input = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const pick = async (files: FileList | null) => {
    const chosen = files?.[0];
    if (!chosen) return;
    setUploading(true);
    try {
      onChange(await uploadAttachment(chosen));
    } catch (failure) {
      addToast(errorDetail(failure, `${chosen.name} could not be uploaded.`), "error");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[12px] text-[#777777] dark:text-slate-400">{label}</span>
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={uploading}
          aria-label={`${file ? "Replace" : "Upload"} ${label}`}
          className="flex items-center gap-1 text-[12px] font-medium text-[#233353] hover:underline disabled:opacity-50 dark:text-sky-300"
        >
          <FiUpload size={11} /> {file ? "Replace" : "Upload"}
        </button>
        <input ref={input} type="file" accept={ATTACHMENT_ACCEPT} className="hidden" onChange={(e) => pick(e.target.files)} />
      </div>
      <AttachmentList
        files={file ? [file] : []}
        uploadingCount={uploading ? 1 : 0}
        onRemove={() => onChange(undefined)}
        empty="Not uploaded."
      />
    </div>
  );
}

export default function VendorForm({
  existing,
  onClose,
}: {
  existing?: Vendor | null;
  /** Editing on the vendor's own page: leave the form, having saved or not. */
  onClose?: (saved: boolean) => void;
}) {
  const router = useRouter();
  const { addToast } = useUIStore();
  const [form, setForm] = useState<Form>(() => fromVendor(existing));
  /* The usual payment terms, chosen as on a PO; a new PO to this vendor
     starts from them. */
  const [terms, setTerms] = useState<TermsValue>(() =>
    existing?.payment_term_type
      ? {
          payment_term_type: existing.payment_term_type,
          advance_percent: existing.advance_percent != null ? String(existing.advance_percent) : EMPTY_TERMS.advance_percent,
          credit_days: existing.credit_days != null ? String(existing.credit_days) : "",
          payment_mode: existing.payment_mode || EMPTY_TERMS.payment_mode,
        }
      : EMPTY_TERMS,
  );
  const [docs, setDocs] = useState<Docs>(existing?.documents || {});
  const [uploading, setUploading] = useState(0);
  /* The named documents on their way up. */
  const [sending, setSending] = useState<Partial<Record<SingleDoc, boolean>>>({});
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  /* Set once Create Vendor was pressed with fields still empty: they are marked. */
  const [asked, setAsked] = useState(false);

  const set = (key: TextKey, value: string) => setForm((c) => ({ ...c, [key]: value }));
  const setCategories = (product_categories: string[]) => setForm((c) => ({ ...c, product_categories }));

  /* GST Number for a registered vendor, Aadhaar for an un-registered one. */
  const unregistered = form.registration_type === "Un-registered";
  const required = existing
    ? []
    : REQUIRED.flatMap((r) => (r.key === "registration_type" ? [r, ...(TAX_REQUIRED[form.registration_type] || [])] : [r]))
        .filter((r) => r.key !== "vendor_type_other" || form.vendor_type === "Other");
  const missing = required.filter((r) => !form[r.key].trim());
  const isRequired = (key: TextKey) => key === "name" || required.some((r) => r.key === key);
  const invalid = (key: TextKey) => (asked && missing.some((r) => r.key === key) ? true : undefined);

  /* The GSTIN, checked as it is typed (format, state code, check digit),
     and on request by the server, which also names the state and PAN. */
  const [gstTouched, setGstTouched] = useState(false);
  const [gstCheck, setGstCheck] = useState<GstinCheck | null>(null);
  const [checkingGst, setCheckingGst] = useState(false);
  const gstProblem = gstTouched ? gstinError(form.gstin) : null;

  const checkGstin = async () => {
    setGstTouched(true);
    setCheckingGst(true);
    try {
      setGstCheck(await verifyGstinApi(form.gstin));
    } catch (failure) {
      addToast(errorDetail(failure, "The GSTIN could not be checked."), "error");
    } finally {
      setCheckingGst(false);
    }
  };

  /* The bank branch behind the IFSC, looked up as soon as a whole code is
     typed (or on Find Bank), filling the bank's details. A reply for a
     code that has since been changed is dropped. */
  const [ifscBranch, setIfscBranch] = useState<IfscBranch | null>(null);
  const [ifscProblem, setIfscProblem] = useState<string | null>(null);
  const [findingBank, setFindingBank] = useState(false);
  const ifscAsked = useRef("");
  /* What the last lookup wrote, so changing the IFSC clears it - but not a
     bank detail somebody typed themselves. */
  const ifscFilled = useRef<Partial<Record<LookupField, string>> | null>(null);

  const findBank = async (code: string) => {
    if (!IFSC_PATTERN.test(code)) {
      setIfscProblem("An IFSC is four letters, 0, then six characters.");
      return;
    }
    ifscAsked.current = code;
    setIfscProblem(null);
    setFindingBank(true);
    try {
      const branch = await lookupIfscApi(code);
      if (ifscAsked.current !== code) return;
      setIfscBranch(branch);
      const found = fromLookup(branch);
      setForm((c) => {
        const next = { ...c };
        const filled: Partial<Record<LookupField, string>> = {};
        LOOKUP_FIELDS.forEach((key) => {
          if (found[key]) next[key] = filled[key] = found[key];
        });
        ifscFilled.current = filled;
        return next;
      });
    } catch (failure) {
      if (ifscAsked.current !== code) return;
      setIfscBranch(null);
      setIfscProblem(errorDetail(failure, "The IFSC could not be looked up. Enter the bank details by hand."));
    } finally {
      if (ifscAsked.current === code) setFindingBank(false);
    }
  };

  const typeIfsc = (value: string) => {
    const code = value.toUpperCase().replace(/\s/g, "");
    const filled = ifscFilled.current;
    ifscFilled.current = null;
    setForm((c) => {
      const next = { ...c, ifsc: code };
      LOOKUP_FIELDS.forEach((key) => {
        if (filled?.[key] !== undefined && c[key] === filled[key]) next[key] = "";
      });
      return next;
    });
    setIfscBranch(null);
    setIfscProblem(null);
    ifscAsked.current = "";
    setFindingBank(false);
    if (IFSC_PATTERN.test(code)) findBank(code);
  };

  const setDoc = (key: SingleDoc, file?: StoredAttachment) =>
    setDocs((c) => {
      const next = { ...c };
      if (file) next[key] = file;
      else delete next[key];
      return next;
    });

  const attachOther = async (files: File[]) => {
    setUploading(files.length);
    try {
      const stored = await uploadAttachments(files, (file, why) => addToast(`${file.name}: ${why}`, "error"));
      setDocs((c) => ({ ...c, other: [...(c.other || []), ...stored] }));
    } finally {
      setUploading(0);
    }
  };

  const attachTo = (slot: SingleDoc) => async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setSending((c) => ({ ...c, [slot]: true }));
    try {
      setDoc(slot, await uploadAttachment(file));
    } catch (failure) {
      addToast(errorDetail(failure, `${file.name} could not be uploaded.`), "error");
    } finally {
      setSending((c) => ({ ...c, [slot]: false }));
    }
  };

  const save = async (submit: boolean) => {
    if (!form.name.trim()) {
      setAsked(true);
      document.getElementById("v-name")?.focus();
      return addToast("Enter the vendor's name.", "error");
    }
    const gstSaveProblem = unregistered ? null : gstinError(form.gstin);
    if (gstSaveProblem) {
      setGstTouched(true);
      return addToast(`GSTIN: ${gstSaveProblem}`, "error");
    }
    const aadhaarProblem = unregistered ? aadhaarError(form.aadhaar) : null;
    if (aadhaarProblem) {
      document.getElementById("v-aadhaar")?.focus();
      return addToast(aadhaarProblem, "error");
    }
    const termsIssue = terms.payment_term_type ? termsProblem(terms) : null;
    if (termsIssue) return addToast(termsIssue, "error");
    if (submit && missing.length) {
      setAsked(true);
      document.getElementById(`v-${missing[0].key}`)?.focus();
      const named = missing.slice(0, 3).map((r) => r.label).join(", ");
      const more = missing.length > 3 ? ` and ${missing.length - 3} more` : "";
      return addToast(`Fill the marked fields to create the vendor: ${named}${more}. Or save it as a draft.`, "error");
    }
    const payload = {
      ...form,
      established_on: form.established_on || null,
      credit_days: form.credit_days === "" ? null : Number(form.credit_days),
      // Chosen terms replace the old free text and credit days on the server.
      ...termsPayload(terms),
      lead_time_days: form.lead_time_days === "" ? null : Number(form.lead_time_days),
      brands: list(form.brands),
      /* Only the identity this registration has is sent. */
      gstin: unregistered ? "" : form.gstin,
      aadhaar: unregistered ? form.aadhaar : "",
      documents: { ...docs, [unregistered ? "gst" : "aadhaar"]: undefined },
      status: !existing && submit ? "PENDING_VERIFICATION" : undefined,
    };
    setSaving(submit ? "submit" : "draft");
    try {
      const answer = await saveVendorApi(payload, existing?.id);
      addToast(answer.message || "Vendor saved.", "success");
      if (onClose) onClose(true);
      else router.push(`/procurement/vendors/${answer.data.id}`);
    } catch {
      /* reported by the API client; the form keeps its input */
    } finally {
      setSaving(null);
    }
  };

  const cancel = () => (onClose ? onClose(false) : router.push("/procurement/vendors"));
  const busy = saving !== null || uploading > 0 || Object.values(sending).some(Boolean);

  const fieldLabel = (key: TextKey, label: ReactNode) => (
    <label className={LABEL} htmlFor={`v-${key}`}>
      {label}
      {isRequired(key) && " *"}
    </label>
  );

  const input = (key: TextKey, label: ReactNode, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      {fieldLabel(key, label)}
      <input id={`v-${key}`} className={FIELD} value={form[key]} aria-invalid={invalid(key)} onChange={(e) => set(key, e.target.value)} {...props} />
    </div>
  );

  const select = (key: TextKey, label: string, placeholder: string, options: { value: string; label: string }[]) => (
    <div>
      {fieldLabel(key, label)}
      <select id={`v-${key}`} className={FIELD} value={form[key]} aria-invalid={invalid(key)} onChange={(e) => set(key, e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </div>
  );

  /* The upload beside an identity number, level with its box. */
  const proof = (slot: SingleDoc, label: string) => (
    <div className="flex items-start sm:justify-end sm:pt-6">
      <div className="w-full sm:w-[180px]">
        <DocumentSlot
          label={label}
          file={docs[slot]}
          uploading={Boolean(sending[slot])}
          onFile={attachTo(slot)}
          onRemove={() => setDoc(slot, undefined)}
          emptyClassName={EMPTY_SLOT}
          filledClassName={FILLED_SLOT}
        />
      </div>
    </div>
  );
  /* What a change of registration takes off the record, said before saving. */
  const dropped = unregistered
    ? (existing?.gstin || existing?.documents?.gst) && "The GSTIN and GST certificate on record are removed when you save."
    : form.registration_type && existing?.aadhaar_last4 && "The Aadhaar on record is removed when you save.";

  /* A value saved before its list is still shown. */
  const countries = choices([...new Set([...COUNTRIES, ...(form.country ? [form.country] : [])])]);
  const dials = DIAL_CODES.some((d) => d.code === form.mobile_dial_code)
    ? DIAL_CODES
    : [...DIAL_CODES, { code: form.mobile_dial_code, flag: "" }];

  return (
    <div className="space-y-5 pb-8">
      <FormPageHeader
        title={existing ? `Edit ${existing.name}` : "Create Vendor"}
        parentLabel="Vendor"
        currentLabel={existing ? existing.vendor_code : "New"}
        badge={existing ? "" : "Draft"}
        actions={
          <>
            <CancelButton onClick={cancel} />
            {existing ? (
              <SubmitButton onClick={() => save(false)} disabled={busy}>{saving ? "Saving..." : "Save Vendor"}</SubmitButton>
            ) : (
              <>
                <DraftButton onClick={() => save(false)} disabled={busy}>{saving === "draft" ? "Saving..." : "Save as Draft"}</DraftButton>
                <SubmitButton onClick={() => save(true)} disabled={busy}>
                  {saving === "submit" ? "Creating..." : "Create Vendor"}
                </SubmitButton>
              </>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <FormCard className="min-w-0">
          <FormSectionBlock first icon={<FiFileText />} title="Vendor Details">
            <div className={GRID}>
              <div className="space-y-4">
                {select("vendor_type", "Vendor Type", "Select vendor type", VENDOR_TYPES)}
                {form.vendor_type === "Other" && input("vendor_type_other", "Please specify vendor type", { maxLength: 100 })}
              </div>
              {input("name", "Vendor Name", { placeholder: "Enter name here", maxLength: 200 })}
              {select("constitution", "Constitution", "Select constitution", CONSTITUTIONS)}
              {input("trade_name", <>Trade Name <span className="text-[10px]">(if different from legal name)</span></>, { placeholder: "Enter name here", maxLength: 200 })}
              {input("website", "Organization Website", { placeholder: "www.company.com", maxLength: 255 })}
              {input("established_on", "Year of establishment", { type: "date", min: "1800-01-01", max: toDateInput(new Date()) })}
              <CategoryPicker value={form.product_categories} onChange={setCategories} />
              {input("brands", "Brands", { placeholder: "Type brand names, separated by commas" })}
              <div className="sm:col-span-2">{select("registration_type", "Registration", "Select registration type", REGISTRATION_TYPES)}</div>
              {/* Which numbers are asked for depends on the registration, so
                  none of them show until it is chosen. */}
              {form.registration_type && (
                <>
                {unregistered ? (
                  <>
                    <div>
                      {input("aadhaar", "Aadhaar", {
                        inputMode: "numeric",
                        autoComplete: "off",
                        maxLength: 14,
                        placeholder: existing?.aadhaar_last4 ? `Saved, ending ${existing.aadhaar_last4}` : "Enter Aadhaar",
                        "aria-describedby": existing?.aadhaar_last4 ? "v-aadhaar-note" : undefined,
                      })}
                      {existing?.aadhaar_last4 && <p id="v-aadhaar-note" className="mt-1 text-[11px] text-slate-400">Leave blank to keep it.</p>}
                    </div>
                    {proof("aadhaar", "Aadhaar")}
                  </>
                ) : (
                  <>
                    <div>
                      {fieldLabel("gstin", "GST Number")}
                      <div className="flex gap-2">
                        <input
                          id="v-gstin"
                          className={FIELD}
                          value={form.gstin}
                          maxLength={15}
                          aria-invalid={Boolean(gstProblem) || invalid("gstin")}
                          placeholder="Enter GSTIN"
                          onChange={(e) => {
                            set("gstin", e.target.value.toUpperCase().replace(/\s/g, ""));
                            setGstCheck(null);
                          }}
                          onBlur={() => setGstTouched(true)}
                        />
                        <button type="button" onClick={checkGstin} disabled={!form.gstin.trim() || checkingGst} className={SIDE_BUTTON}>
                          {checkingGst ? "Checking..." : "Check"}
                        </button>
                      </div>
                      {gstProblem ? (
                        <p className="mt-1 text-[11px] text-rose-500">{gstProblem}</p>
                      ) : gstCheck?.valid ? (
                        <p className="mt-1 flex items-start gap-1 text-[11px] text-emerald-700">
                          <FiCheckCircle className="mt-0.5 shrink-0" />
                          <span>
                            Valid GSTIN{gstCheck.state ? ` · ${gstCheck.state}` : ""}{gstCheck.pan ? ` · PAN ${gstCheck.pan}` : ""}.{" "}
                            <span className="text-slate-400">{gstCheck.live.detail}</span>
                          </span>
                        </p>
                      ) : gstCheck && !gstCheck.valid ? (
                        <p className="mt-1 text-[11px] text-rose-500">{gstCheck.reason}</p>
                      ) : null}
                    </div>
                    {proof("gst", "GST Certificate")}
                  </>
                )}
                {input("pan", "PAN Number", { maxLength: 10, placeholder: "Enter PAN" })}
                {proof("pan", "PAN Card")}
                </>
              )}
              {(dropped || (existing && form.registration_type)) && (
                <p className="text-[11px] text-amber-700 sm:col-span-2 dark:text-amber-300">
                  {dropped || `Changing the ${unregistered ? "Aadhaar" : "GSTIN"} sends the vendor back for verification.`}
                </p>
              )}
              {input("registration_no", "Registration Number", { maxLength: 60 })}
              {input("coi_number", "COI Number", { maxLength: 60 })}
            </div>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiMapPin />} title="Address Information">
            <div className={GRID}>
              {input("address", "Street Address", { placeholder: "Street Address, Building, Suite", maxLength: 500 })}
              {input("state", "State / Province", { placeholder: "State", maxLength: 100 })}
              {input("city", "City", { placeholder: "City", maxLength: 100 })}
              {select("country", "Country", "Select here", countries)}
              <div className="sm:col-span-2">{input("pin_code", "PIN / ZIP Code", { placeholder: "Pin Code", maxLength: 10 })}</div>
            </div>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiUser />} title="Primary Contact">
            <div className={GRID}>
              {input("contact_person", "Full Name", { placeholder: "Enter full name", maxLength: 150 })}
              {input("designation", "Designation", { placeholder: "e.g. Procurement Manager", maxLength: 100 })}
              <div>
                {fieldLabel("mobile", "Mobile Number")}
                <div className="flex gap-2">
                  <select
                    aria-label="Country code"
                    className={`${FIELD} !w-[104px] shrink-0 !px-2`}
                    value={form.mobile_dial_code}
                    onChange={(e) => set("mobile_dial_code", e.target.value)}
                  >
                    {dials.map((dial) => (
                      <option key={dial.code} value={dial.code}>{dial.flag} {dial.code}</option>
                    ))}
                  </select>
                  <input
                    id="v-mobile"
                    className={FIELD}
                    type="tel"
                    inputMode="tel"
                    maxLength={20}
                    value={form.mobile}
                    aria-invalid={invalid("mobile")}
                    onChange={(e) => set("mobile", e.target.value.replace(/[^\d +-]/g, ""))}
                  />
                </div>
              </div>
              {input("email", "Email Address", { type: "email", placeholder: "Enter email address", maxLength: 200 })}
            </div>
          </FormSectionBlock>

          {/* A whole IFSC fills the bank name, branch, address, PIN and MICR
              from Razorpay's IFSC lookup. */}
          <FormSectionBlock icon={<FiCreditCard />} title="Banking Details">
            <div className={GRID}>
              {input("account_holder", "Beneficiary Account Name", { maxLength: 150 })}
              {input("bank_name", "Bank Name", { placeholder: "Type Bank Name", maxLength: 150 })}
              {input("branch", "Branch Name", { maxLength: 150 })}
              {input("account_number", "Account Number", { inputMode: "numeric", autoComplete: "off", maxLength: 40 })}
              {select("account_type", "Account Type", "Account type", ACCOUNT_TYPES)}
              <div>
                {fieldLabel("ifsc", "IFSC Code")}
                <div className="flex gap-2">
                  <input
                    id="v-ifsc"
                    className={FIELD}
                    value={form.ifsc}
                    maxLength={11}
                    aria-invalid={Boolean(ifscProblem) || invalid("ifsc")}
                    aria-describedby="v-ifsc-note"
                    onChange={(e) => typeIfsc(e.target.value)}
                  />
                  <button type="button" onClick={() => findBank(form.ifsc)} disabled={!form.ifsc.trim() || findingBank} className={SIDE_BUTTON}>
                    {findingBank ? "Finding..." : "Find Bank"}
                  </button>
                </div>
                <div id="v-ifsc-note" aria-live="polite">
                  {ifscProblem ? (
                    <p className="mt-1 text-[11px] text-rose-500">{ifscProblem}</p>
                  ) : ifscBranch ? (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700">
                      <FiCheckCircle className="shrink-0" />
                      Filled the bank details from this IFSC.
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-400">Fills the bank name, branch, address, PIN and MICR.</p>
                  )}
                </div>
              </div>
              {input("micr", "MICR Code", { inputMode: "numeric", maxLength: 9 })}
              {input("bank_pin", "PIN / ZIP Code", { inputMode: "numeric", maxLength: 6, placeholder: "Pin Code", "aria-label": "Bank PIN or ZIP code" })}
              <div className="sm:col-span-2">
                <label className={LABEL} htmlFor="v-bank_address">Bank Address</label>
                {/* Two lines: a branch address is longer than one field shows.
                    White like the fields around it, over the form card's
                    grey for text areas. */}
                <textarea
                  id="v-bank_address"
                  rows={2}
                  maxLength={500}
                  className={`${AREA} resize-none !bg-white dark:!bg-[#071929]`}
                  value={form.bank_address}
                  onChange={(e) => set("bank_address", e.target.value)}
                />
              </div>
              {input("cheque_number", "Cancelled Cheque", { inputMode: "numeric", maxLength: 20, placeholder: "Enter Cheque Number" })}
              <div className="flex items-end sm:justify-end">
                <div className="w-full sm:w-[180px]">
                  <DocumentSlot
                    label="Cancelled Cheque"
                    file={docs.bank}
                    uploading={Boolean(sending.bank)}
                    onFile={attachTo("bank")}
                    onRemove={() => setDoc("bank", undefined)}
                    emptyClassName={EMPTY_SLOT}
                    filledClassName={FILLED_SLOT}
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <PaymentTermsFields value={terms} onChange={setTerms} idPrefix="v-terms" required={false} />
                {!terms.payment_term_type && form.payment_terms && (
                  <p className="mt-1.5 text-[11px] text-[#777777] dark:text-slate-400">
                    On record as: {form.payment_terms}
                    {form.credit_days ? `, ${form.credit_days} credit days` : ""}. Choose the terms to replace it.
                  </p>
                )}
              </div>
            </div>
            {existing && (
              <p className="mt-3 text-[11px] text-amber-700">Changing the account number or IFSC sends the vendor back for verification.</p>
            )}
          </FormSectionBlock>

          <FormSectionBlock icon={<FiTruck />} title="Commercial Terms">
            <div className={GRID}>
              {input("lead_time_days", "Delivery Lead Time (days)", { type: "number", min: 0 })}
              {input("freight_terms", "Freight Terms", { maxLength: 300 })}
              <div className="sm:col-span-2">{input("warranty_terms", "Warranty Terms", { maxLength: 300 })}</div>
            </div>
          </FormSectionBlock>
        </FormCard>

        <div className="space-y-5 xl:sticky xl:top-[var(--form-header-offset,0px)] xl:self-start">
          <FormCard>
            <FormSectionBlock first icon={<FiFile />} title="Attached Documents">
              <div className="space-y-4">
                <Dropzone uploading={uploading} onFiles={attachOther} />
                <AttachmentList
                  files={docs.other || []}
                  uploadingCount={uploading}
                  onRemove={(index) => setDocs((c) => ({ ...c, other: (c.other || []).filter((_, at) => at !== index) }))}
                />
                <p className="text-[11px] text-[#999999]">
                  {form.registration_type
                    ? `${unregistered ? "Aadhaar" : "GST"}, PAN and the cancelled cheque (beside their numbers) are needed before the vendor can be verified.`
                    : "Choose the Registration to add the tax numbers and their documents."}
                </p>
                <DocSlot label="MSME Certificate" file={docs.msme} onChange={(f) => setDoc("msme", f)} />
                <div>
                  <label className={LABEL} htmlFor="v-remarks">Remarks</label>
                  <textarea
                    id="v-remarks"
                    rows={4}
                    className={AREA}
                    placeholder="Anything to remember about this vendor..."
                    value={form.remarks}
                    onChange={(e) => set("remarks", e.target.value)}
                  />
                </div>
              </div>
            </FormSectionBlock>
          </FormCard>
        </div>
      </div>
    </div>
  );
}

/** Pick what the vendor supplies from Masters > Product Categories.
 *  Names already on the vendor that the list no longer has (older free
 *  text) stay as they are until removed. */
function CategoryPicker({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const [options, setOptions] = useState<string[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    getProductCategoriesApi(true)
      .then((rows) => live && setOptions(rows.map((row) => row.name)))
      .catch((failure) => live && setFailed(errorDetail(failure, "Could not load product categories.")));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const chosen = useMemo(() => new Set(value.map((v) => v.toLowerCase())), [value]);
  const term = query.trim().toLowerCase();
  const matches = useMemo(
    () => options.filter((name) => !chosen.has(name.toLowerCase()) && (!term || name.toLowerCase().includes(term))).slice(0, 50),
    [options, chosen, term],
  );

  const add = (name: string) => {
    onChange([...value, name]);
    setQuery("");
  };

  return (
    <div
      ref={box}
      className="relative"
      onBlur={(event) => {
        /* Tabbing on shuts the list, so it does not cover the next fields. */
        const next = event.relatedTarget as Node | null;
        if (next && !box.current?.contains(next)) setOpen(false);
      }}
    >
      <label className={LABEL} htmlFor="v-categories">Product Category</label>
      <div className="flex min-h-[39px] flex-wrap items-center gap-1.5 rounded-lg border border-[#d1d1d1] bg-white px-2 py-1 focus-within:border-[#233353] dark:border-[#17304a] dark:bg-[#071929]">
        {value.map((name) => (
          <span key={name} className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[12px] text-slate-700 dark:bg-[#0d2336] dark:text-slate-200">
            {name}
            <button type="button" aria-label={`Remove ${name}`} onClick={() => onChange(value.filter((v) => v !== name))} className="text-slate-400 hover:text-rose-500">
              <FiX size={11} />
            </button>
          </span>
        ))}
        <input
          id="v-categories"
          role="combobox"
          aria-expanded={open}
          aria-controls="v-categories-list"
          className="field-compact min-w-[140px] flex-1 border-none bg-transparent px-1 py-1 text-[13px] outline-none"
          placeholder={value.length ? "Add another..." : "Search and pick categories"}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (matches[0]) add(matches[0]);
            } else if (e.key === "Escape") {
              setOpen(false);
            } else if (e.key === "Backspace" && !query && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
        />
      </div>
      {failed && <p className="mt-1 text-[11px] text-rose-500">{failed}</p>}
      {open && !failed && (
        <ul id="v-categories-list" role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-[#17304a] dark:bg-[#071929]">
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-[12px] text-slate-400">
              {options.length ? "No matching category. Add it under Masters > Product Categories." : "Loading categories..."}
            </li>
          ) : (
            matches.map((name) => (
              <li key={name} role="option" aria-selected={false}>
                <button type="button" onClick={() => add(name)} className="w-full px-3 py-1.5 text-left text-[12px] text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#0d2336]">
                  {name}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
