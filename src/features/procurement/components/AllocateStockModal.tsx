"use client";

/* Allocate Stock: take what a store already holds for an approved request.
 * The quantity is held in that store until it is issued; what is not
 * allocated goes on the purchase requisition. Serial-numbered products need
 * the serial of each unit, as on the Stock page's issues. */

import { useEffect, useState } from "react";
import { FiMinus, FiPlus } from "react-icons/fi";

import Modal from "@/components/ui/Modal";
import { useUIStore } from "@/lib/store/ui.store";

import {
  allocateStockApi,
  errorDetail,
  getRequisitionStockApi,
  type Requisition,
  type RequisitionStockLine,
} from "../api/procurement.api";
import { INPUT, LABEL } from "./shared";

const serialList = (text: string) => text.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);

/** S.No, product, specification, requested, allocate, balance. */
const GRID = "md:grid-cols-[32px_minmax(0,1.2fr)_minmax(0,1.4fr)_76px_92px_84px]";
const STEP = "flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 disabled:opacity-30 dark:border-[#17304a]";

export default function AllocateStockModal({
  pr,
  onClose,
  onDone,
}: {
  pr: Requisition;
  onClose: () => void;
  onDone: (next: Requisition) => void;
}) {
  const { addToast } = useUIStore();
  const [lines, setLines] = useState<RequisitionStockLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warehouse, setWarehouse] = useState("");
  const [amounts, setAmounts] = useState<Record<number, number>>({});
  const [serials, setSerials] = useState<Record<number, string>>({});
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);

  /* Stock this request already holds counts as available to it again. */
  const held = (itemId: number, store?: string) =>
    (pr.allocations || [])
      .filter((a) => a.requisition_item_id === itemId && !a.issued && (!store || a.warehouse_name === store))
      .reduce((sum, a) => sum + a.quantity, 0);

  useEffect(() => {
    getRequisitionStockApi(pr.id)
      .then((answer) => {
        setLines(answer);
        const first = pr.allocations?.find((a) => !a.issued)?.warehouse_name;
        const stores = answer.flatMap((line) => line.stores);
        setWarehouse(stores.find((s) => s.warehouse_name === first)?.warehouse_id || stores[0]?.warehouse_id || "");
      })
      .catch((failure) => setError(errorDetail(failure, "Could not check the stock.")));
  }, [pr]);

  const stores = [...new Map((lines || []).flatMap((l) => l.stores).map((s) => [s.warehouse_id, s.warehouse_name])).entries()];
  const storeName = stores.find(([id]) => id === warehouse)?.[1] || "";

  const rows = (lines || []).map((line) => {
    const requested = line.open + held(line.requisition_item_id);
    const available = (line.stores.find((s) => s.warehouse_id === warehouse)?.available || 0) + held(line.requisition_item_id, storeName);
    const most = Math.max(0, Math.min(requested, Math.floor(available * 1000) / 1000));
    const amount = Math.min(amounts[line.requisition_item_id] ?? most, most);
    return { line, requested, available, most, amount, item: pr.items?.find((i) => i.id === line.requisition_item_id) };
  });
  const allocating = rows.reduce((sum, r) => sum + r.amount, 0);
  const asked = rows.reduce((sum, r) => sum + r.requested, 0);

  const setAmount = (id: number, value: number) => setAmounts((c) => ({ ...c, [id]: Math.max(0, value) }));

  const save = async () => {
    for (const row of rows) {
      const units = serialList(serials[row.line.requisition_item_id] || "");
      if (row.line.has_serials && row.amount > 0 && units.length !== row.amount) {
        return addToast(`${row.line.product_name}: enter ${row.amount} serial number${row.amount === 1 ? "" : "s"}.`, "error");
      }
    }
    setBusy(true);
    try {
      const answer = await allocateStockApi(pr.id, {
        warehouse_id: warehouse || null,
        remarks,
        lines: rows.map((row) => ({
          requisition_item_id: row.line.requisition_item_id,
          quantity: row.amount,
          serials: row.line.has_serials && row.amount > 0 ? serialList(serials[row.line.requisition_item_id] || "") : [],
        })),
      });
      addToast(answer.message || "Allocation saved.", "success");
      onDone(answer.data);
    } catch {
      /* the server's reason is shown by the API client; the entries stay */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={() => !busy && onClose()} title="Allocate Stock" size="lg">
      {error ? (
        <p role="alert" className="text-[13px] text-rose-600">{error}</p>
      ) : !lines ? (
        <p className="text-[13px] text-[#777777]">Checking the stores...</p>
      ) : (
        <div className="space-y-4">
          <p className="text-[12px] text-[#777777] dark:text-slate-400">
            {storeName ? `Reserve available units from ${storeName}. ` : "Nothing needed is in stock in this company's stores. "}
            Anything you don&apos;t allocate moves to a purchase requisition.
          </p>
          {stores.length > 1 && (
            <label className="block max-w-xs">
              <span className={LABEL}>From store</span>
              <select className={INPUT} value={warehouse} onChange={(e) => { setWarehouse(e.target.value); setAmounts({}); }}>
                {stores.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            </label>
          )}

          <dl className="grid grid-cols-3 gap-3 rounded-lg border border-[#ececec] p-3 dark:border-[#17304a]">
            {[
              ["On hand", rows.reduce((sum, r) => sum + r.available, 0)],
              ["To Procure", asked - allocating],
              ["Allocating", `${allocating}/${asked}`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-[11px] text-[#777777]">{label}</dt>
                <dd className="text-[15px] font-semibold text-[#141414] dark:text-white">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="rounded-lg border border-[#ececec] dark:border-[#17304a]">
            <div className={`hidden gap-3 border-b border-[#ececec] px-3 py-3 text-[12px] text-[#777777] md:grid dark:border-[#17304a] ${GRID}`} aria-hidden>
              <span>S.No</span><span>Product</span><span>Specification</span><span>Requested</span><span>Allocate</span><span>Balance</span>
            </div>
            <ol className="divide-y divide-[#f3f3f3] dark:divide-[#17304a]">
              {rows.map((row, i) => {
                const name = row.line.product_name;
                const itemId = row.line.requisition_item_id;
                return (
                  <li key={itemId} className="px-3 py-3">
                    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 md:grid md:gap-3 ${GRID}`}>
                      <span className="w-5 text-[12px] md:w-auto">{i + 1}</span>
                      <span className="min-w-0 flex-1 text-[13px] font-semibold text-[#141414] dark:text-white">{name}</span>
                      <span className="w-full text-[12px] text-[#555555] md:w-auto dark:text-slate-300">
                        {row.item?.specification || row.line.sku || "Not in the catalogue, so not in stock"}
                      </span>
                      <span className="text-[12px]"><span className="text-[#777777] md:sr-only">Requested </span>{row.requested}</span>
                      <span className="flex items-center gap-1">
                        <button type="button" aria-label={`Allocate fewer of ${name}`} disabled={row.amount <= 0} onClick={() => setAmount(itemId, row.amount - 1)} className={STEP}>
                          <FiMinus size={11} />
                        </button>
                        <output aria-label={`Allocating of ${name}`} className="w-8 text-center text-[13px] tabular-nums">{row.amount}</output>
                        <button type="button" aria-label={`Allocate more of ${name}`} disabled={row.amount >= row.most} onClick={() => setAmount(itemId, row.amount + 1)} className={STEP}>
                          <FiPlus size={11} />
                        </button>
                      </span>
                      <span className="min-w-[64px] justify-self-start rounded-md bg-amber-50 px-2 py-1 text-center text-[11px] font-medium text-amber-700 dark:bg-amber-950/30">
                        {row.requested - row.amount} to PR
                      </span>
                    </div>
                    {row.line.has_serials && row.amount > 0 && (
                      <label className="mt-2 block md:pl-12">
                        <span className={LABEL}>Serial numbers of the {row.amount} being allocated</span>
                        <textarea
                          rows={2}
                          className={INPUT}
                          placeholder="One per line, or separated by commas"
                          value={serials[itemId] || ""}
                          onChange={(e) => setSerials((c) => ({ ...c, [itemId]: e.target.value }))}
                        />
                        <span className="mt-1 block text-[11px] text-[#777777]">{serialList(serials[itemId] || "").length} entered</span>
                      </label>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>

          <label className="block">
            <span className={LABEL}>Remarks</span>
            <textarea rows={3} maxLength={2000} className={INPUT} placeholder="Enter specific hardware requirements or customisation requests..." value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </label>

          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={onClose} className="h-10 rounded-lg border border-slate-200 px-4 text-[13px] dark:border-[#17304a]">
              Back
            </button>
            <button type="button" disabled={busy} onClick={save} className="flex h-10 items-center gap-1.5 rounded-lg bg-[#243454] px-4 text-[13px] font-medium text-white hover:bg-[#18243a] disabled:opacity-50">
              <FiPlus size={13} /> {busy ? "Allocating..." : "Allocate & Review"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
