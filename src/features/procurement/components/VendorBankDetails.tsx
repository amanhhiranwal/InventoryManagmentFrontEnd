"use client";

/* The Purchase Order's Banking Details, as the design draws them: the chosen
 * vendor's account, corrected in place by someone with vendor.manage. Only
 * the bank fields are sent, and the server checks the permission. */

import { useState } from "react";
import { FiEdit2, FiHome } from "react-icons/fi";

import { FormSectionBlock } from "@/components/crm/FormCard";
import { useUIStore } from "@/lib/store/ui.store";

import { lookupIfscApi, updateVendorBankApi, type Vendor } from "../api/procurement.api";
import { InfoRow } from "./PreRequisitionParts";

/** Label, field and longest value, in the design's order. */
const FIELDS = [
  ["account_holder", "Beneficiary Account Name", 150],
  ["bank_name", "Bank Name", 150],
  ["branch", "Branch Name", 150],
  ["account_number", "Account Number", 40],
  ["ifsc", "IFSC Code", 11],
  ["bank_pin", "PIN/ZIP Code", 6],
] as const;

type Draft = Record<(typeof FIELDS)[number][0], string>;

const INPUT =
  "h-10 w-full rounded-lg border border-[#d1d1d1] bg-white px-3 text-[13px] text-[#141414] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

export default function VendorBankDetails({ vendor, mayEdit, onSaved }: { vendor: Vendor | null; mayEdit: boolean; onSaved: (vendor: Vendor) => void }) {
  const { addToast } = useUIStore();
  /* What is being typed, and for which vendor: choosing another closes it. */
  const [editing, setEditing] = useState<{ vendorId: number; draft: Draft } | null>(null);
  const [saving, setSaving] = useState(false);
  const draft = editing && editing.vendorId === vendor?.id ? editing.draft : null;

  const open = () => {
    if (!vendor) return;
    setEditing({ vendorId: vendor.id, draft: Object.fromEntries(FIELDS.map(([key]) => [key, vendor[key] || ""])) as Draft });
  };
  const set = (key: keyof Draft, value: string) => setEditing((e) => (e ? { ...e, draft: { ...e.draft, [key]: value } } : e));

  /* A whole IFSC names its bank and branch; what was typed stays if the
     lookup does not answer. */
  const setIfsc = (value: string) => {
    const code = value.toUpperCase().replace(/\s/g, "");
    set("ifsc", code);
    if (code.length !== 11) return;
    lookupIfscApi(code)
      .then((found) => {
        const pin = found.address.match(/\b[1-9]\d{5}\b/)?.[0];
        setEditing((e) =>
          e && e.draft.ifsc === code
            ? { ...e, draft: { ...e.draft, bank_name: found.bank || e.draft.bank_name, branch: found.branch || e.draft.branch, bank_pin: pin || e.draft.bank_pin } }
            : e,
        );
      })
      .catch(() => addToast(`${code} could not be looked up. Type the bank and branch.`, "error"));
  };

  const save = async () => {
    if (!vendor || !draft) return;
    setSaving(true);
    try {
      const answer = await updateVendorBankApi(vendor.id, draft);
      onSaved(answer.data);
      setEditing(null);
      addToast(answer.message || "Bank details saved.", "success");
    } catch {
      /* the server's reason is shown by the API client; the fields stay */
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormSectionBlock
      icon={<FiHome />}
      title="Banking Details"
      action={
        mayEdit && !draft ? (
          <button
            type="button"
            onClick={open}
            disabled={!vendor}
            title={vendor ? undefined : "Choose the vendor first"}
            className="flex items-center gap-1.5 text-[12px] text-[#555555] hover:underline disabled:opacity-50 disabled:hover:no-underline dark:text-slate-300"
          >
            <FiEdit2 size={12} /> Edit Bank Details
          </button>
        ) : undefined
      }
    >
      <div className="mt-4 rounded-lg bg-[#f6f6f6] p-4 dark:bg-[#0b2034]">
        <p className="mb-3 border-b border-[#e4e4e4] pb-2 text-[13px] text-[#777777] dark:border-[#17304a] dark:text-slate-400">Vendor Banking Details</p>
        {draft ? (
          <>
            <div className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
              {FIELDS.map(([key, label, length]) => (
                <label key={key} className="block">
                  <span className="mb-1 block text-[12px] text-[#777777] dark:text-slate-400">{label}</span>
                  <input
                    className={INPUT}
                    maxLength={length}
                    autoComplete="off"
                    inputMode={key === "account_number" || key === "bank_pin" ? "numeric" : "text"}
                    value={draft[key]}
                    onChange={(e) => (key === "ifsc" ? setIfsc(e.target.value) : set(key, e.target.value))}
                  />
                </label>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-amber-700 dark:text-amber-300">
              This changes the vendor&apos;s record. A new account number or IFSC has to be verified again.
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} disabled={saving} className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-medium disabled:opacity-50 dark:border-[#17304a] dark:bg-[#071929]">
                Cancel
              </button>
              <button type="button" onClick={save} disabled={saving} className="h-9 rounded-lg bg-[#243454] px-3.5 text-[13px] font-medium text-white hover:bg-[#18243a] disabled:opacity-50">
                {saving ? "Saving..." : "Save Bank Details"}
              </button>
            </div>
          </>
        ) : (
          <dl className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
            {FIELDS.map(([key, label]) => (
              <InfoRow key={key} label={label} value={vendor?.[key]} />
            ))}
          </dl>
        )}
      </div>
    </FormSectionBlock>
  );
}
