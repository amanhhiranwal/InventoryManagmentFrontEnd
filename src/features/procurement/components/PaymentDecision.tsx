"use client";

/* Accounts' decision on one PO instalment, the same dialog wherever it is
 * taken (Payment Approvals queue, its calendar, the payment's own page):
 *
 *   Approve    optional remarks
 *   Return     the reason, required (procurement see it)
 *   Mark Paid  the UTR or cheque it went by, the day it went, remarks and
 *              the proof (bank advice, receipt) - all optional
 *
 * The server checks the permission and every field again. */

import { useState } from "react";

import Modal from "@/components/ui/Modal";
import type { StoredAttachment } from "@/features/attachments/attachments.api";
import DownloadButton from "@/features/fulfilment/components/DownloadButton";
import { toDateInput } from "@/lib/datetime";
import { useUIStore } from "@/lib/store/ui.store";

import { downloadPurchaseOrderPdfApi, paymentActionApi, type PaymentAction } from "../api/procurement.api";
import { AttachmentsField, INPUT, LABEL, money } from "./shared";

/** What the dialog needs to know about the instalment. */
export interface DecisionTarget {
  id: number;
  purchase_order_id: number;
  po_number: string;
  label: string;
  amount: number;
  vendor_name?: string | null;
  mode?: string | null;
  bank_name?: string | null;
  reference?: string | null;
  cheque_number?: string | null;
}

export type Decision = Extract<PaymentAction, "APPROVE" | "REJECT" | "MARK_PAID">;

const VERB: Record<Decision, string> = { APPROVE: "Approve", REJECT: "Return", MARK_PAID: "Mark Paid" };
const TONE: Record<Decision, string> = {
  APPROVE: "bg-[#243454] hover:bg-[#18243a]",
  REJECT: "bg-rose-600 hover:bg-rose-700",
  MARK_PAID: "bg-emerald-600 hover:bg-emerald-700",
};
const BUTTON = "rounded-lg px-3.5 py-2 text-[13px] font-medium disabled:opacity-50";

/** How the money goes: the cheque, or the transfer and its reference. */
export const howPaid = (p: Pick<DecisionTarget, "mode" | "bank_name" | "reference" | "cheque_number">) =>
  (p.mode === "PDC"
    ? [`Cheque${p.cheque_number ? ` ${p.cheque_number}` : ""}`, p.bank_name]
    : ["Bank transfer", p.bank_name, p.reference]
  )
    .filter(Boolean)
    .join(", ");

export default function PaymentDecision({
  target,
  action,
  onClose,
  onDone,
}: {
  target: DecisionTarget | null;
  action: Decision | null;
  onClose: () => void;
  /** After the server accepted it, to reload whatever the page shows. */
  onDone: () => void | Promise<void>;
}) {
  const { addToast } = useUIStore();
  const today = toDateInput(new Date());
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [proof, setProof] = useState<StoredAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  /* A fresh form each time it opens on an instalment. */
  const key = target && action ? `${target.id}:${action}` : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    setNote("");
    setReference("");
    setPaidOn(today);
    setProof([]);
  }

  const confirm = async () => {
    if (!target || !action) return;
    if (action === "REJECT" && !note.trim()) return addToast("Say why it is being returned.", "error");
    if (action === "MARK_PAID" && paidOn > today) return addToast("The paid-on date cannot be in the future.", "error");
    setBusy(true);
    try {
      const answer = await paymentActionApi(
        target.purchase_order_id,
        target.id,
        action,
        note.trim() || undefined,
        action === "MARK_PAID" ? { paid_reference: reference.trim() || undefined, paid_on: paidOn || undefined, proof } : undefined,
      );
      addToast(answer.message || "Instalment updated.", "success");
      onClose();
      await onDone();
    } catch {
      /* the API client shows the server's reason; the dialog keeps the input */
    } finally {
      setBusy(false);
    }
  };

  const open = Boolean(target && action);
  const verb = action ? VERB[action] : "";

  return (
    <Modal isOpen={open} onClose={() => !busy && onClose()} title={target ? `${verb}: ${target.po_number}` : ""} size="md">
      {target && action && (
        <div className="space-y-4">
          <p className="text-[13px] text-slate-700 dark:text-slate-200">
            {target.label} of <span className="font-semibold">{money(target.amount)}</span>
            {target.vendor_name ? ` to ${target.vendor_name}` : ""}, {howPaid(target)}.
          </p>
          {/* The whole PO to check against, for those who cannot open it. */}
          <DownloadButton label="Download PO" download={() => downloadPurchaseOrderPdfApi(target.purchase_order_id, target.po_number)} />

          {action === "MARK_PAID" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="paid-ref">UTR or cheque number</label>
                {/* Focused on open: the reference is what accounts type first. */}
                <input id="paid-ref" autoFocus className={INPUT} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" />
              </div>
              <div>
                <label className={LABEL} htmlFor="paid-on">Paid on</label>
                <input id="paid-on" type="date" max={today} className={INPUT} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
              </div>
            </div>
          )}

          <div>
            <label className={LABEL} htmlFor="decision-note">
              {action === "REJECT" ? "Why is it being returned? *" : "Remarks (optional)"}
            </label>
            <textarea
              id="decision-note"
              rows={3}
              autoFocus={action !== "MARK_PAID"}
              className={INPUT}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {action === "MARK_PAID" && (
            <AttachmentsField
              value={proof}
              onChange={setProof}
              label="Proof of payment"
              hint="Optional: the bank advice, a receipt or the cheque copy."
            />
          )}

          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={onClose} className={`${BUTTON} border border-slate-200 text-slate-700 dark:border-[#17304a] dark:text-slate-200`}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={confirm} className={`${BUTTON} text-white ${TONE[action]}`}>
              {busy ? "Saving..." : verb}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
