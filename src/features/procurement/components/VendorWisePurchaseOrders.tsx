"use client";

/**
 * Purchase orders from a comparison, vendor by vendor.
 *
 * Procurement picks a vendor for each item (the lowest landed cost is
 * picked to start with), and can split an item's quantity across vendors -
 * 6 laptops from one, 4 from another. The parts then group by vendor, one
 * purchase order each, and every order gets its own terms: payment (from the
 * vendor's usual terms), delivery, warranty and transport - in the product
 * price, or paid separately with its charge. "Generate" raises them all
 * as drafts in one go, or none if any is refused.
 */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  createVendorPurchaseOrdersApi,
  getVendorApi,
  type Comparison,
  type ProcurementMeta,
  type Vendor,
} from "@/features/procurement/api/procurement.api";
import PaymentTermsFields, { termsPayload, termsProblem, type TermsValue } from "@/features/procurement/components/PaymentTerms";
import { INPUT, LABEL, Panel, money } from "@/features/procurement/components/shared";
import { useUIStore } from "@/lib/store/ui.store";

type Row = Comparison["rows"][number];

/** One part of an item: the vendor (quotation) and how many from it. */
interface Part {
  qid: number | null;
  qty: string;
}

interface OrderInput {
  terms?: TermsValue;
  delivery?: string;
  warranty?: string;
  /** "included" in the price, or "separate" with a charge. */
  transport?: "included" | "separate";
  charge?: string;
  remarks?: string;
}

const num = (v: number | string | null | undefined) => Number(v || 0);

/** The vendor to start with for a line: lowest landed cost, else lowest rate, else the first quote. */
function firstPick(row: Row, open: Set<number>): number | null {
  const quotes = Object.entries(row.quotes).filter(([qid]) => open.has(Number(qid)));
  if (!quotes.length) return null;
  const best = quotes.find(([, c]) => c.lowest_landed) || quotes.find(([, c]) => c.lowest_rate) || quotes[0];
  return Number(best[0]);
}

const vendorTerms = (v?: Vendor): TermsValue | undefined =>
  v?.payment_term_type
    ? {
        payment_term_type: v.payment_term_type,
        advance_percent: v.advance_percent != null ? String(v.advance_percent) : "50",
        credit_days: v.credit_days != null ? String(v.credit_days) : "",
        payment_mode: v.payment_mode || "BANK_TRANSFER",
      }
    : undefined;

const BLANK_TERMS: TermsValue = { payment_term_type: "", advance_percent: "50", credit_days: "", payment_mode: "BANK_TRANSFER" };

export default function VendorWisePurchaseOrders({
  cmp,
  covered,
  ordered,
  meta,
  budget,
}: {
  cmp: Comparison;
  /** Lines already fully on live POs. */
  covered: Set<number>;
  /** How much of each line is covered so far (POs and issues from stock), by requisition item id. */
  ordered: Record<string, number>;
  meta: ProcurementMeta | null;
  /** The project budget the manager recorded, to compare against. */
  budget?: number | null;
}) {
  const router = useRouter();
  const { addToast } = useUIStore();

  const usable = new Set(cmp.columns.filter((c) => !c.expired).map((c) => c.quotation_id));
  const openRows = cmp.rows.filter((r) => !covered.has(r.requisition_item_id));

  /* The parts chosen per line; a line left out of the map is one part:
     its first pick, for everything still to be ordered. */
  const [split, setSplit] = useState<Record<number, Part[]>>({});
  const [inputs, setInputs] = useState<Record<number, OrderInput>>({});
  const [vendors, setVendors] = useState<Record<number, Vendor>>({});
  const [busy, setBusy] = useState(false);
  /* Vendors already asked for, so each is fetched once. */
  const requested = useRef(new Set<number>());

  const stillOpen = (row: Row) => Math.max(0, num(row.quantity) - num(ordered[String(row.requisition_item_id)]));
  const partsFor = (row: Row): Part[] =>
    split[row.requisition_item_id] ?? [{ qid: firstPick(row, usable), qty: String(stillOpen(row)) }];
  const setParts = (row: Row, parts: Part[]) => setSplit((c) => ({ ...c, [row.requisition_item_id]: parts }));

  /* Group the parts by quotation: one PO each. */
  const groups = cmp.columns
    .map((column) => ({
      column,
      lines: openRows.flatMap((row) =>
        partsFor(row)
          .filter((p) => p.qid === column.quotation_id && num(p.qty) > 0)
          .map((p) => ({ row, qty: num(p.qty) })),
      ),
    }))
    .filter((g) => g.lines.length > 0);

  const vendorIds = groups.map((g) => g.column.vendor_id).join(",");
  useEffect(() => {
    for (const id of vendorIds ? vendorIds.split(",").map(Number) : []) {
      if (requested.current.has(id)) continue;
      requested.current.add(id);
      getVendorApi(id)
        .then((v) => setVendors((c) => ({ ...c, [id]: v })))
        .catch(() => {
          /* Reported by the API client; the terms are then chosen by hand. */
        });
    }
  }, [vendorIds]);

  const input = (qid: number) => inputs[qid] || {};
  const setInput = (qid: number, patch: Partial<OrderInput>) => setInputs((c) => ({ ...c, [qid]: { ...c[qid], ...patch } }));

  /* What each order resolves to, with the defaults filled in. */
  const orders = groups.map(({ column, lines }) => {
    const i = input(column.quotation_id);
    /* Each quoted amount in proportion to the part taken from this vendor. */
    const priced = lines.map(({ row, qty }) => {
      const cell = row.quotes[String(column.quotation_id)];
      const part = num(cell?.quantity) ? qty / num(cell?.quantity) : 1;
      return { row, qty, cell, freight: num(cell?.freight) * part, total: num(cell?.total) * part };
    });
    const quotedFreight = priced.reduce((s, p) => s + p.freight, 0);
    const transport = i.transport || (quotedFreight > 0 ? "separate" : "included");
    const charge = i.charge ?? (quotedFreight > 0 ? String(Math.round(quotedFreight * 100) / 100) : "");
    const goods = priced.reduce((s, p) => s + p.total - p.freight, 0);
    const amount = goods + (transport === "separate" ? num(charge) : 0);
    return {
      column,
      lines,
      terms: i.terms || vendorTerms(vendors[column.vendor_id]) || BLANK_TERMS,
      delivery: i.delivery ?? column.delivery_terms ?? "",
      warranty: i.warranty ?? column.warranty_terms ?? "",
      transport,
      charge,
      remarks: i.remarks ?? "",
      amount,
      notLowest: priced.some((p) => p.cell && !p.cell.lowest_landed),
    };
  });
  const grand = orders.reduce((s, o) => s + o.amount, 0);

  const problem = (() => {
    for (const row of openRows) {
      const parts = partsFor(row).filter((p) => p.qid !== null);
      const total = parts.reduce((s, p) => s + num(p.qty), 0);
      if (parts.some((p) => !(num(p.qty) > 0))) return `${row.product_name}: enter how many from each vendor.`;
      if (total > stillOpen(row) + 1e-9) return `${row.product_name}: ${total} chosen, but only ${stillOpen(row)} is still to be ordered.`;
      const over = parts.find((p) => num(p.qty) > num(row.quotes[String(p.qid)]?.quantity) + 1e-9);
      if (over) return `${row.product_name}: more than the vendor quoted.`;
      if (new Set(parts.map((p) => p.qid)).size < parts.length) return `${row.product_name}: the same vendor is chosen twice.`;
    }
    if (!orders.length) return "Choose a vendor for at least one item.";
    for (const o of orders) {
      const t = termsProblem(o.terms);
      if (t) return `${o.column.vendor_name}: ${t}`;
      if (o.transport === "separate" && !(num(o.charge) > 0)) return `${o.column.vendor_name}: enter the transport charge, or mark it included in the price.`;
    }
    return null;
  })();

  const generate = async () => {
    if (problem) return addToast(problem, "error");
    setBusy(true);
    try {
      const answer = await createVendorPurchaseOrdersApi(
        cmp.requisition_id,
        orders.map((o) => ({
          quotation_id: o.column.quotation_id,
          requisition_item_ids: o.lines.map((l) => l.row.requisition_item_id),
          quantities: Object.fromEntries(o.lines.map((l) => [String(l.row.requisition_item_id), l.qty])),
          ...termsPayload(o.terms),
          delivery_terms: o.delivery.trim() || null,
          warranty_terms: o.warranty.trim() || null,
          transport_included: o.transport === "included",
          transport_charge: o.transport === "separate" ? num(o.charge) : null,
          remarks: o.remarks.trim() || undefined,
        })),
      );
      addToast(answer.message, "success");
      router.push(answer.data.length === 1 ? `/procurement/purchase-orders/${answer.data[0].id}` : "/procurement/purchase-orders");
    } catch {
      /* Reported by the API client; every choice stays as it was. */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Purchase Orders, Vendor-wise">
      {openRows.length === 0 ? (
        <p className="text-[13px] text-[#777777]">Every item is already on a purchase order.</p>
      ) : (
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-[#141414] dark:text-white">1. Choose a vendor for each item</legend>
            <ul className="divide-y divide-[#f3f3f3] rounded-lg border border-[#ececec] dark:divide-[#17304a] dark:border-[#17304a]">
              {cmp.rows.map((row) => {
                const done = covered.has(row.requisition_item_id);
                const parts = done ? [] : partsFor(row);
                const options = cmp.columns.filter((c) => row.quotes[String(c.quotation_id)] && !c.expired);
                const open = stillOpen(row);
                const chosen = parts.reduce((s, p) => s + (p.qid !== null ? num(p.qty) : 0), 0);
                const onPo = num(ordered[String(row.requisition_item_id)]);
                return (
                  <li key={row.requisition_item_id} className="flex flex-col gap-2 px-3 py-2.5 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[#141414] dark:text-slate-200">{row.product_name}</p>
                      <p className="text-[11px] text-[#777777]">
                        {row.quantity} {row.uom} needed
                        {onPo > 0 && !done && `, ${onPo} already covered, ${open} to order`}
                        {done && <span className="ml-2 text-emerald-600">Already on a PO</span>}
                        {!done && parts.length > 1 && (
                          <span className={chosen > open ? "ml-2 text-rose-600" : "ml-2"}>
                            {chosen} of {open} split
                          </span>
                        )}
                      </p>
                    </div>
                    {!done && (
                      <div className="w-full space-y-1.5 md:w-[440px]">
                        {parts.map((part, index) => (
                          <div key={index} className="flex items-center gap-2">
                            <label className="min-w-0 flex-1">
                              <span className="sr-only">Vendor {index + 1} for {row.product_name}</span>
                              <select
                                className={INPUT}
                                value={part.qid ?? ""}
                                onChange={(e) =>
                                  setParts(row, parts.map((p, i) => (i === index ? { ...p, qid: e.target.value ? Number(e.target.value) : null } : p)))
                                }
                              >
                                <option value="">{index === 0 ? "Not now" : "Choose a vendor"}</option>
                                {options.map((c) => {
                                  const cell = row.quotes[String(c.quotation_id)];
                                  return (
                                    <option key={c.quotation_id} value={c.quotation_id}>
                                      {c.vendor_name}: {money(Number(cell.unit_rate))} each
                                      {cell.lowest_landed ? " (lowest landed)" : ""}
                                    </option>
                                  );
                                })}
                              </select>
                            </label>
                            <label className="w-20 shrink-0">
                              <span className="sr-only">Quantity from vendor {index + 1} for {row.product_name}</span>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                disabled={part.qid === null}
                                className={INPUT}
                                value={part.qty}
                                onChange={(e) => setParts(row, parts.map((p, i) => (i === index ? { ...p, qty: e.target.value } : p)))}
                              />
                            </label>
                            {parts.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Remove vendor ${index + 1} for ${row.product_name}`}
                                onClick={() => setParts(row, parts.filter((_, i) => i !== index))}
                                className="shrink-0 rounded-md px-1.5 text-[16px] leading-none text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))}
                        {options.length > 1 && parts.length < options.length && (
                          <button
                            type="button"
                            onClick={() => {
                              const used = new Set(parts.map((p) => p.qid));
                              const next = options.find((c) => !used.has(c.quotation_id));
                              const left = open - chosen;
                              if (left > 0) {
                                setParts(row, [...parts, { qid: next?.quotation_id ?? null, qty: String(left) }]);
                              } else {
                                /* Nothing left over: the new vendor takes half of the last one's share. */
                                const last = parts[parts.length - 1];
                                const half = Math.floor(num(last.qty) / 2);
                                setParts(row, [
                                  ...parts.slice(0, -1),
                                  { ...last, qty: String(num(last.qty) - half) },
                                  { qid: next?.quotation_id ?? null, qty: String(half) },
                                ]);
                              }
                            }}
                            className="text-[11px] font-medium text-[#233353] hover:underline dark:text-sky-300"
                          >
                            + Split with another vendor
                          </button>
                        )}
                        {options.length === 0 && <span className="block text-[11px] text-amber-700">No current quotation for this item.</span>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>

          {orders.length > 0 && (
            <div>
              <p className="mb-2 text-[13px] font-semibold text-[#141414] dark:text-white">
                2. Terms for each purchase order ({orders.length})
              </p>
              <ol className="space-y-3">
                {orders.map((o, index) => {
                  const qid = o.column.quotation_id;
                  const id = `po${qid}`;
                  return (
                    <li key={qid} className="rounded-lg border border-[#ececec] p-4 dark:border-[#17304a]">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-[14px] font-semibold text-[#233353] dark:text-sky-300">
                          PO {index + 1}: {o.column.vendor_name}
                        </h3>
                        <p className="text-[14px] font-semibold tabular-nums">{money(o.amount)}</p>
                      </div>
                      <p className="mt-0.5 text-[12px] text-[#777777]">
                        {o.lines.map((l) => `${l.row.product_name} (${l.qty})`).join(", ")}
                      </p>

                      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="md:col-span-2">
                          {vendors[o.column.vendor_id]?.payment_term_type && !inputs[qid]?.terms && (
                            <p className="mb-1 text-[11px] text-[#777777]">Filled in from the vendor&apos;s usual payment terms.</p>
                          )}
                          <PaymentTermsFields
                            value={o.terms}
                            onChange={(terms) => setInput(qid, { terms })}
                            meta={meta}
                            total={o.amount}
                            idPrefix={`${id}-terms`}
                          />
                        </div>
                        <label className="block">
                          <span className={LABEL}>Delivery terms</span>
                          <input className={INPUT} value={o.delivery} onChange={(e) => setInput(qid, { delivery: e.target.value })} placeholder="e.g. Door delivery to the Noida store" />
                        </label>
                        <label className="block">
                          <span className={LABEL}>Warranty</span>
                          <input className={INPUT} value={o.warranty} onChange={(e) => setInput(qid, { warranty: e.target.value })} placeholder="e.g. 1 year onsite" />
                        </label>
                        <fieldset className="md:col-span-2">
                          <legend className={LABEL}>Transport *</legend>
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-5">
                            <label className="flex items-center gap-2 text-[13px]">
                              <input type="radio" name={`${id}-transport`} checked={o.transport === "included"} onChange={() => setInput(qid, { transport: "included" })} className="accent-[#233353]" />
                              Included in the product price (₹0)
                            </label>
                            <label className="flex items-center gap-2 text-[13px]">
                              <input type="radio" name={`${id}-transport`} checked={o.transport === "separate"} onChange={() => setInput(qid, { transport: "separate" })} className="accent-[#233353]" />
                              Paid separately
                            </label>
                            {o.transport === "separate" && (
                              <label className="flex items-center gap-2 text-[13px]">
                                <span className="sr-only">Transport charge</span>₹
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  inputMode="decimal"
                                  className={`${INPUT} w-36`}
                                  value={o.charge}
                                  onChange={(e) => setInput(qid, { charge: e.target.value })}
                                  aria-label={`Transport charge for ${o.column.vendor_name}`}
                                />
                              </label>
                            )}
                          </div>
                        </fieldset>
                        <label className="block md:col-span-2">
                          <span className={LABEL}>Remarks</span>
                          <textarea rows={2} className={INPUT} value={o.remarks} onChange={(e) => setInput(qid, { remarks: e.target.value })} />
                        </label>
                      </div>
                      {o.notLowest && (
                        <p className="mt-2 text-[11px] text-amber-700">
                          Not the lowest landed cost for every item. Say why in the remarks - the approvers will see it.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          <div className="flex flex-col gap-2 border-t border-[#f3f3f3] pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#17304a]">
            <div className="text-[13px]">
              <span className="font-semibold">Total {money(grand)}</span>
              {budget != null && (
                <span className={`ml-2 text-[12px] ${grand > budget ? "text-rose-600" : "text-[#777777]"}`}>
                  against a project budget of {money(budget)}
                  {grand > budget ? `, over by ${money(grand - budget)}` : ""}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={busy || !orders.length}
              onClick={generate}
              className="h-9 rounded-lg bg-[#243454] px-4 text-[13px] font-medium text-white hover:bg-[#18243a] disabled:opacity-50"
            >
              {busy ? "Generating..." : `Generate ${orders.length} Purchase Order${orders.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}
