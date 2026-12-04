"use client";

/**
 * Check stock first: on an approved requisition, what of each line is
 * already in a store of the requisition's company. What is in stock can be
 * issued to the requester's department instead of bought - procurement
 * asks, the store approves on the Stock page (Department Issues), and only
 * then does the stock move. What is left open is bought as usual.
 */

import { useCallback, useEffect, useState } from "react";

import Modal from "@/components/ui/Modal";
import { hasPermission } from "@/features/auth/utils/permissions";
import { getRequisitionStockApi, errorDetail, type RequisitionStockLine } from "@/features/procurement/api/procurement.api";
import { INPUT, LABEL, Panel } from "@/features/procurement/components/shared";
import { createStockDocumentApi, submitStockDocumentApi } from "@/features/stock/api/stock.api";
import { useUIStore } from "@/lib/store/ui.store";

const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

export default function StockFirstPanel({
  requisitionId,
  department,
  onIssued,
}: {
  requisitionId: number;
  /** Who the goods go to, for the dialog's wording. */
  department: string;
  /** Called after an issue is sent to the store, to refresh the page. */
  onIssued: () => void;
}) {
  const { addToast } = useUIStore();
  const canIssue = hasPermission("department_issue.create");
  const [lines, setLines] = useState<RequisitionStockLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issuing, setIssuing] = useState<RequisitionStockLine | null>(null);
  const [store, setStore] = useState("");
  const [amount, setAmount] = useState("");
  const [serials, setSerials] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setLines(await getRequisitionStockApi(requisitionId));
    } catch (err) {
      setError(errorDetail(err, "Could not check the stock."));
    }
  }, [requisitionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (line: RequisitionStockLine) => {
    const first = line.stores[0];
    setIssuing(line);
    setStore(first?.warehouse_id || "");
    setAmount(String(Math.min(line.open, first?.available || 0)));
    setSerials("");
  };

  const chosenStore = issuing?.stores.find((s) => s.warehouse_id === store);
  const serialList = serials.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);

  const send = async () => {
    if (!issuing || !chosenStore) return;
    const n = Number(amount);
    if (!(n > 0)) return addToast("Enter how many to issue.", "error");
    if (n > issuing.open) return addToast(`Only ${qty(issuing.open)} is still needed.`, "error");
    if (n > chosenStore.available) return addToast(`${chosenStore.warehouse_name} has only ${qty(chosenStore.available)}.`, "error");
    if (issuing.has_serials && serialList.length !== n)
      return addToast(`Enter ${n} serial number${n === 1 ? "" : "s"}, one per unit.`, "error");
    setBusy(true);
    try {
      const doc = await createStockDocumentApi("department-issues", {
        warehouse_id: store,
        requisition_id: requisitionId,
        reason: `Issue to ${department}`,
        lines: [
          {
            sku: issuing.sku || undefined,
            quantity: n,
            serials: issuing.has_serials ? serialList : [],
            requisition_item_id: issuing.requisition_item_id,
          },
        ],
      });
      await submitStockDocumentApi("department-issues", doc.id);
      addToast(`${doc.doc_number} sent to the store for approval.`, "success");
      setIssuing(null);
      await load();
      onIssued();
    } catch (err) {
      addToast(errorDetail(err, "Could not send the issue to the store."), "error");
    } finally {
      setBusy(false);
    }
  };

  const inStock = (lines || []).filter((l) => l.available > 0 && l.open > 0).length;

  return (
    <Panel title="Check Stock First">
      {error ? (
        <p role="alert" className="text-[13px] text-rose-600">{error}</p>
      ) : !lines ? (
        <p className="text-[13px] text-[#777777]">Checking the stores...</p>
      ) : (
        <>
          <p className="mb-3 text-[12px] text-[#777777] dark:text-slate-400">
            {inStock
              ? `${inStock} line${inStock === 1 ? " is" : "s are"} in stock: issue ${inStock === 1 ? "it" : "them"} to ${department} instead of buying. What stays open is bought as usual.`
              : lines.every((l) => l.open <= 0)
                ? "Every line is covered by purchase orders or issues from stock."
                : "Nothing still needed is in stock in this company's stores. Buy it as usual."}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[12px]">
              <thead className="text-[#777777]">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">Item</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Needed</th>
                  <th className="py-1.5 pr-3 text-right font-normal">On POs</th>
                  <th className="py-1.5 pr-3 text-right font-normal">From stock</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Still open</th>
                  <th className="py-1.5 pr-3 font-normal">In stock</th>
                  <th className="py-1.5 font-normal"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f3f3f3] dark:divide-[#17304a]">
                {lines.map((line) => (
                  <tr key={line.requisition_item_id} className="align-top">
                    <td className="py-2 pr-3">
                      <span className="font-medium text-[#141414] dark:text-slate-200">{line.product_name}</span>
                      <span className="block font-mono text-[11px] text-[#777777]">{line.sku || "Not in the catalogue"}</span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{qty(line.needed)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{qty(line.ordered)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{qty(line.issued)}</td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums">{qty(line.open)}</td>
                    <td className="py-2 pr-3">
                      {line.stores.length === 0 ? (
                        <span className="text-[#999999]">None</span>
                      ) : (
                        line.stores.map((s) => (
                          <span key={s.warehouse_id} className="block text-emerald-700 dark:text-emerald-400">
                            {qty(s.available)} at {s.warehouse_name}
                          </span>
                        ))
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {canIssue && line.open > 0 && line.available > 0 && (
                        <button
                          type="button"
                          onClick={() => open(line)}
                          className="whitespace-nowrap rounded-lg border border-[#233353] px-2.5 py-1 text-[12px] font-medium text-[#233353] hover:bg-[#233353] hover:text-white dark:border-sky-300 dark:text-sky-300"
                        >
                          Issue from stock
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal isOpen={issuing !== null} onClose={() => !busy && setIssuing(null)} title="Issue from stock" size="md">
        {issuing && (
          <div className="space-y-3">
            <p className="text-[12px] text-[#777777]">
              {issuing.product_name} to {department}. The store approves it on the Stock page; only then does the stock move.
            </p>
            <label className="block">
              <span className={LABEL}>From store *</span>
              <select className={INPUT} value={store} onChange={(e) => setStore(e.target.value)}>
                {issuing.stores.map((s) => (
                  <option key={s.warehouse_id} value={s.warehouse_id}>
                    {s.warehouse_name} ({qty(s.available)} available)
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={LABEL}>Quantity * (up to {qty(Math.min(issuing.open, chosenStore?.available || 0))})</span>
              <input type="number" min="0" step="any" inputMode="decimal" className={INPUT} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            {issuing.has_serials && (
              <label className="block">
                <span className={LABEL}>Serial numbers * (one per unit)</span>
                <textarea rows={3} className={INPUT} value={serials} onChange={(e) => setSerials(e.target.value)} placeholder="One per line, or separated by commas" />
                <span className="mt-1 block text-[11px] text-[#777777]">{serialList.length} entered</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" disabled={busy} onClick={() => setIssuing(null)} className="h-9 rounded-lg border border-slate-200 px-4 text-[13px] dark:border-[#17304a]">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={send}
                className="h-9 rounded-lg bg-[#243454] px-4 text-[13px] font-medium text-white hover:bg-[#18243a] disabled:opacity-50"
              >
                {busy ? "Sending..." : "Send to the store"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </Panel>
  );
}
