"use client";

/**
 * A purchase requisition. While it is a draft, procurement settles what
 * stock does not cover - quantities, tax, estimated prices and the delivery
 * address - and sends it for approval by amount. After that it is the
 * summary, decided here by whoever the approval waits on, and the start of
 * the purchase order once approved. A rejected one stays a summary until
 * Edit & Resubmit. A draft raised without a pre-requisition is edited on its
 * own form. The server decides what each person may do (the can_* flags)
 * and checks it again.
 */

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiArrowLeft, FiBox, FiCheck, FiCheckCircle, FiDownload, FiEdit2, FiGitBranch, FiInfo, FiMapPin, FiPlus, FiSend, FiX } from "react-icons/fi";

import { ProcessStep, SectionCard } from "@/components/crm/DetailSections";
import FormPageHeader, { DraftButton } from "@/components/crm/FormPageHeader";
import Modal from "@/components/ui/Modal";
import {
  decidePurchaseApi,
  errorDetail,
  getRequisitionApi,
  getRequisitionMetaApi,
  logRequisitionActivityApi,
  savePurchaseApi,
  submitPurchaseApi,
  type DeliveryWarehouse,
  type Requisition,
  type RequisitionItem,
} from "@/features/procurement/api/procurement.api";
import AllocateStockModal from "@/features/procurement/components/AllocateStockModal";
import { ApprovalBanner } from "@/features/procurement/components/ApprovalAndActivity";
import { BudgetCheck, COLUMN_CARD, DeliveryInfo, InfoColumns, PrSummary, ProjectInformation, Remarks } from "@/features/procurement/components/PreRequisitionParts";
import PurchaseRequisitionForm from "@/features/procurement/components/PurchaseRequisitionForm";
import {
  DeliveryAddressFields,
  LINE_BOX,
  LINE_HEAD,
  QtyStepper,
  TaxBox,
  deliveryBody,
  deliveryIssue,
  deliveryOf,
  shareDelivery,
  type Delivery,
} from "@/features/procurement/components/RequestFields";
import { ErrorState, Loading, PurchasePill, day, money, when } from "@/features/procurement/components/shared";
import { downloadFile } from "@/lib/downloadFile";
import { useUIStore } from "@/lib/store/ui.store";

const WHITE = "flex h-9 items-center gap-1.5 rounded-lg bg-white px-3.5 text-[13px] font-medium text-[#141414] hover:bg-slate-50 disabled:opacity-50 dark:border dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200";
const NAVY = "flex h-9 items-center gap-1.5 rounded-lg bg-[#243454] px-3.5 text-[13px] font-medium text-white hover:bg-[#18243a] disabled:opacity-50";
const SMALL = "flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium";
/* The design's table: S.No, product, specification, category, qty, tax, price. */
const GRID = "md:grid-cols-[52px_minmax(96px,1.1fr)_minmax(108px,1.3fr)_minmax(100px,1.1fr)_116px_92px_112px]";
const CRUMB = "hover:text-[#233353] hover:underline dark:hover:text-sky-300";

type Draft = {
  id: number;
  quantity: string;
  tax_percent: string;
  est_unit_price: string;
  delivery: Delivery;
};

const draftsOf = (pr: Requisition): Draft[] =>
  shareDelivery(
    (pr.items || [])
      .filter((item) => (item.to_procure || 0) > 0)
      .map((item) => ({
        id: item.id!,
        quantity: String(item.to_procure),
        tax_percent: item.tax_percent != null ? String(item.tax_percent) : "18",
        est_unit_price: item.est_unit_price != null ? String(item.est_unit_price) : "",
        delivery: deliveryOf(item),
      })),
  );

const lineAmount = (line: Draft) =>
  (Number(line.quantity) || 0) * (Number(line.est_unit_price) || 0) * (1 + (Number(line.tax_percent) || 0) / 100);

export default function PurchaseRequisitionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { addToast } = useUIStore();

  const [pr, setPr] = useState<Requisition | null>(null);
  const [lines, setLines] = useState<Draft[]>([]);
  const [warehouses, setWarehouses] = useState<DeliveryWarehouse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "send" | "decide" | "download" | null>(null);
  const [allocating, setAllocating] = useState(false);
  const [sent, setSent] = useState(false);
  const [remark, setRemark] = useState("");
  const remarkBox = useRef<HTMLTextAreaElement>(null);
  /** Edit & Resubmit was pressed on a rejected one. */
  const [revising, setRevising] = useState(false);

  const show = useCallback((next: Requisition) => {
    setPr(next);
    setLines(draftsOf(next));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      show(await getRequisitionApi(id));
    } catch (failure) {
      setError(errorDetail(failure, "Could not load this purchase requisition."));
    }
  }, [id, show]);

  useEffect(() => {
    load();
  }, [load]);

  const rejected = pr?.purchase_status === "RETURNED";
  const mayChange = Boolean(pr?.can_edit_purchase) && (!rejected || revising);
  const editable = mayChange && !pr?.direct;
  useEffect(() => {
    if (!editable) return;
    getRequisitionMetaApi()
      .then((meta) => setWarehouses(meta.warehouses))
      .catch(() => addToast("Could not load the delivery warehouses.", "error"));
  }, [editable, addToast]);

  if (error) return <ErrorState text={error} onRetry={load} />;
  if (!pr) return <Loading text="Loading purchase requisition..." />;
  if (!pr.purchase_number) {
    return (
      <ErrorState
        text="No purchase requisition has been raised for this request yet."
        onRetry={() => router.push(`/procurement/requisitions/${pr.id}`)}
      />
    );
  }
  if (pr.direct && mayChange) return <PurchaseRequisitionForm existing={pr} onSaved={show} />;

  const stores = warehouses.filter((w) => w.company_id === pr.company_id);
  const items = new Map((pr.items || []).map((item) => [item.id!, item]));
  const held = (pr.allocations || []).filter((a) => !a.issued);
  const heldUnits = held.reduce((sum, a) => sum + a.quantity, 0);
  const buying = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  const total = editable ? lines.reduce((sum, l) => sum + lineAmount(l), 0) : pr.estimated_total || 0;
  const approvals = (pr.approvals || []).filter((a) => a.stage === "PURCHASE");
  const budget = pr.budget ? { ...pr.budget, this_purchase: total, left: pr.budget.allotted - pr.budget.used_by_others - total } : null;
  const stage = pr.purchase_stage;
  const cancelled = stage === "CANCELLED";

  const set = (lineId: number, patch: Partial<Draft>) => setLines((c) => c.map((l) => (l.id === lineId ? { ...l, ...patch } : l)));
  /* One address for the requisition; each line carries it. */
  const setDelivery = (delivery: Delivery) => setLines((c) => c.map((l) => ({ ...l, delivery })));
  /* As saved, for the summary: one block for each address and whose it is. */
  const places = new Map<string, { item: RequisitionItem; products: string[] }>();
  for (const line of lines) {
    const item = items.get(line.id);
    if (!item) continue;
    const key = [item.delivery_location, item.delivery_address].filter(Boolean).join("\n");
    places.set(key, { item, products: [...(places.get(key)?.products || []), item.product_name] });
  }

  const payload = () =>
    lines.map((line) => ({
      id: line.id,
      quantity: line.quantity === "" ? null : Number(line.quantity),
      tax_percent: line.tax_percent === "" ? null : Number(line.tax_percent),
      est_unit_price: line.est_unit_price === "" ? null : Number(line.est_unit_price),
      ...deliveryBody(line.delivery),
    }));

  const addRemark = async (remarks: string) => {
    try {
      const answer = await logRequisitionActivityApi(pr.id, "Note", remarks);
      setPr(answer.data); // the entries typed in the table are kept
      return true;
    } catch {
      return false; // the API client shows the server's reason
    }
  };

  const save = async (send: boolean) => {
    if (send) {
      const unpriced = lines.find((l) => !(Number(l.est_unit_price) > 0));
      if (unpriced) return addToast(`${items.get(unpriced.id)?.product_name}: enter the estimated unit price.`, "error");
      const issue = deliveryIssue(lines.map((l) => ({ name: items.get(l.id)?.product_name || "", delivery: l.delivery })));
      if (issue) return addToast(issue, "error");
    }
    setBusy(send ? "send" : "save");
    try {
      /* What is typed in Remarks goes along, so it is not lost. */
      if (!send && remark.trim() && (await addRemark(remark.trim()))) setRemark("");
      const saved = await savePurchaseApi(pr.id, payload());
      if (!send) {
        show(saved.data);
        addToast("Saved.", "success");
        return;
      }
      show((await submitPurchaseApi(pr.id, remark.trim() || undefined)).data);
      setRemark("");
      setRevising(false);
      setSent(true);
    } catch {
      /* the server's reason is shown by the API client; the entries stay */
    } finally {
      setBusy(null);
    }
  };

  /* No pop-up: the decision takes what is written in Remarks. */
  const decide = async (decision: "APPROVE" | "REJECT") => {
    const remarks = remark.trim();
    if (decision === "REJECT" && !remarks) {
      remarkBox.current?.focus();
      return addToast("Write the reason in Remarks, then press Reject.", "error");
    }
    setBusy("decide");
    try {
      show((await decidePurchaseApi(pr.id, decision, remarks)).data);
      setRemark("");
      addToast(decision === "APPROVE" ? "Approved." : "Rejected, and procurement has been told.", "success");
    } catch {
      /* the reason is shown by the API client; the remark stays */
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    setBusy("download");
    try {
      await downloadFile(`/api/v1/purchase-requisitions/${pr.id}/purchase/pdf`, `${pr.purchase_number}.pdf`);
    } catch {
      /* the API client shows why */
    } finally {
      setBusy(null);
    }
  };

  const approvalStep = cancelled
    ? { state: "todo" as const, title: "Approval", caption: "Cancelled" }
    : pr.purchase_status === "APPROVED"
      ? { state: "done" as const, title: "Approved", caption: pr.purchase_approved_at ? when(pr.purchase_approved_at) : "" }
      : pr.purchase_status === "PENDING_APPROVAL"
        ? { state: "current" as const, title: "Approval Pending", caption: `Waiting on ${pr.waiting_on?.approver_label || "the approver"}` }
        : rejected && !revising
          ? { state: "current" as const, title: "Rejected", caption: "Not approved" }
          : { state: "current" as const, title: "Send For Approval", caption: "Not sent yet" };

  return (
    <div className="min-h-full space-y-4 pb-8">
      <FormPageHeader
        title="Purchase Requisitions"
        parentLabel={
          pr.direct ? (
            <Link href="/procurement/purchase-requisitions" className={CRUMB}>Purchase Requisition</Link>
          ) : (
            <>
              <Link href="/procurement/requisitions" className={CRUMB}>Pre-Requisite Order</Link>
              {" › "}
              <Link href={`/procurement/requisitions/${pr.id}`} className={CRUMB}>#{pr.pr_number}</Link>
            </>
          )
        }
        currentLabel={pr.direct ? `#${pr.purchase_number}` : editable ? "Purchase Requisition" : "Purchase Requisition Summary"}
        badge=""
        after={
          <>
            <PurchasePill pr={pr} />
            {(pr.priority === "HIGH" || pr.priority === "URGENT") && (
              <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-600 dark:bg-rose-950/30">High</span>
            )}
          </>
        }
        actions={
          editable ? (
            <>
              {pr.can_allocate && (
                <button type="button" onClick={() => setAllocating(true)} className={WHITE}>
                  <FiEdit2 size={13} /> Edit Allocation
                </button>
              )}
              <DraftButton onClick={() => save(false)} disabled={busy !== null}>
                {busy === "save" ? "Saving..." : "Save as Draft"}
              </DraftButton>
              <button type="button" onClick={() => save(true)} disabled={busy !== null || !lines.length} className={NAVY}>
                <FiSend size={13} /> {busy === "send" ? "Sending..." : "Send for Approval"}
              </button>
            </>
          ) : (
            <>
              <Link href={pr.is_procurement ? "/procurement/purchase-requisitions" : "/procurement/requisitions"} className={WHITE}>
                <FiArrowLeft size={13} /> Back to {pr.is_procurement ? "Purchase Requisitions" : "Pre-Requisitions"}
              </Link>
              <button type="button" onClick={download} disabled={busy !== null} className={WHITE}>
                <FiDownload size={13} /> {busy === "download" ? "Preparing..." : "Download"}
              </button>
              {rejected && pr.can_edit_purchase && (
                <button type="button" onClick={() => setRevising(true)} className={NAVY}>
                  <FiEdit2 size={13} /> Edit &amp; Resubmit
                </button>
              )}
              {pr.is_procurement && !rejected && (
                <button
                  type="button"
                  disabled={!pr.can_create_po}
                  title={
                    pr.can_create_po
                      ? undefined
                      : stage === "APPROVED"
                        ? "Your role does not raise purchase orders"
                        : stage === "COMPLETED"
                          ? "Already on a purchase order"
                          : "Available once approved"
                  }
                  onClick={() => router.push(`/procurement/purchase-orders/new?requisition=${pr.id}`)}
                  className={NAVY}
                >
                  <FiPlus size={13} /> Create PO
                </button>
              )}
            </>
          )
        }
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className={COLUMN_CARD}>
          {pr.purchase_status === "PENDING_APPROVAL" && !cancelled && approvals.length > 0 && (
            <ApprovalBanner
              state="PENDING"
              heading={pr.can_decide_purchase ? undefined : "Waiting for approval"}
              steps={approvals.filter((a) => a.round === pr.approval_round)}
              requestedBy={pr.purchase_raised_name}
              requestedAt={pr.purchase_submitted_at}
              reason={`${pr.purchase_number} needs approval before the items can be procured. Estimated amount: ${money(pr.estimated_total)}.`}
              actions={
                pr.can_decide_purchase ? (
                  <>
                    <button type="button" disabled={busy !== null} onClick={() => decide("REJECT")} className={`${SMALL} border border-rose-300 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:bg-transparent`}>
                      <FiX size={13} /> Reject
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => decide("APPROVE")} className={`${SMALL} bg-[#273756] text-white hover:bg-[#18243a] disabled:opacity-50`}>
                      <FiCheck size={13} /> Approve PR
                    </button>
                  </>
                ) : undefined
              }
            />
          )}

          {heldUnits > 0 && (
            <div className="flex gap-3 rounded-xl border border-slate-300 bg-slate-50 p-4 dark:border-[#17304a] dark:bg-[#0b2034]">
              <FiInfo className="mt-0.5 shrink-0" size={18} />
              <div>
                <p className="text-[14px] font-semibold text-[#141414] dark:text-white">{heldUnits} unit{heldUnits === 1 ? "" : "s"} reserved from Stock</p>
                <p className="text-[11px] text-[#555555] dark:text-slate-300">
                  Allocated from {[...new Set(held.map((a) => a.warehouse_name))].join(", ")} under {[...new Set(held.map((a) => a.doc_number))].join(", ")}.
                  This purchase requisition covers only the remaining {buying} unit{buying === 1 ? "" : "s"}; reserved stock stays locked to #{pr.pr_number} until it is issued.
                </p>
              </div>
            </div>
          )}

          <SectionCard icon={<FiInfo size={15} />} title="Purchase Requisition Details">
            <InfoColumns
              left={[
                ["PR ID", `#${pr.purchase_number}`],
                ["Employee ID", pr.employee_id],
                ["Requested by", pr.requester_name],
                ["Required by Date", day(pr.required_by)],
                ["Requisition Type", pr.purchase_type_label],
              ]}
              right={[
                ["Raised Date", day(pr.purchase_raised_at)],
                ["Location", pr.requester_location],
                ["Department", pr.department_name],
                ["Company Cost", pr.company_name],
                [
                  "Pre-Requisition ID",
                  pr.direct ? null : <Link href={`/procurement/requisitions/${pr.id}`} className={CRUMB}>#{pr.pr_number}</Link>,
                ],
              ]}
            />
          </SectionCard>

          <ProjectInformation pr={pr} />

          {lines.length > 0 && (
            <SectionCard icon={<FiMapPin size={15} />} title="Delivery Address">
              {editable ? (
                <DeliveryAddressFields lines={lines.map((line) => line.delivery)} stores={stores} onChange={setDelivery} />
              ) : (
                <div className="space-y-5 divide-y divide-[#f3f3f3] [&>*+*]:pt-5 dark:divide-[#17304a]">
                  {[...places].map(([key, place]) => (
                    <DeliveryInfo key={key} item={place.item} products={places.size > 1 ? place.products : undefined} />
                  ))}
                </div>
              )}
            </SectionCard>
          )}

          <SectionCard icon={<FiBox size={15} />} title="Items to Procure">
            <div className="overflow-x-auto rounded-xl border border-[#e4e4e4] dark:border-[#17304a]">
              <div className="md:min-w-[712px]">
                <div className={`hidden border-b border-[#e4e4e4] text-[12px] text-[#777777] md:grid dark:border-[#17304a] dark:text-slate-400 ${GRID}`} aria-hidden>
                  {["S.No", "Product", "Specification", "Category", "Qty", "Tax", "EST. Unit Price"].map((heading, i) => (
                    <span key={heading} className={`${LINE_HEAD} ${i ? "" : "text-center"}`}>{heading}</span>
                  ))}
                </div>
                {lines.length === 0 && <p className="px-3 py-4 text-[12px] text-slate-400">Everything is covered from stock.</p>}
                <ol className="max-md:divide-y max-md:divide-[#f3f3f3] md:py-1.5 dark:max-md:divide-[#17304a]">
                  {lines.map((line, i) => {
                    const item = items.get(line.id)!;
                    const name = item.product_name;
                    const label = "mb-1 block text-[11px] text-[#777777] md:sr-only";
                    const text = "text-[12px] text-[#141414] [overflow-wrap:anywhere] dark:text-slate-200";
                    const cell = "col-span-2 min-w-0 md:col-span-1 md:px-2.5";
                    return (
                      <li key={line.id} className={`grid grid-cols-2 items-center gap-2 px-3 py-3 md:gap-0 md:px-0 md:py-2 ${GRID}`}>
                        <span className={`${cell} text-[12px] md:text-center`}>
                          <span className="md:hidden">Item </span>{i + 1}
                        </span>
                        <span className={cell}>
                          <span className="block text-[13px] font-semibold text-[#141414] [overflow-wrap:anywhere] dark:text-white">{name}</span>
                          <span className="block text-[11px] text-[#777777]">{item.sku}</span>
                        </span>
                        <span className={`${cell} whitespace-pre-line ${text}`}>{item.specification || "—"}</span>
                        <span className={`${cell} ${text}`}>{item.category || "—"}</span>
                        <div className={cell}>
                          <span className={label}>Qty</span>
                          {editable ? (
                            <QtyStepper bare name={name} min={1} value={line.quantity} onChange={(quantity) => set(line.id, { quantity })} />
                          ) : (
                            <span className="text-[12px]">{line.quantity} {item.uom}</span>
                          )}
                        </div>
                        <label className="block min-w-0 md:px-2.5">
                          <span className={label}>Tax %<span className="sr-only"> of {name}</span></span>
                          {editable ? (
                            <TaxBox value={line.tax_percent} onChange={(tax_percent) => set(line.id, { tax_percent })} />
                          ) : (
                            <span className="text-[12px]">{line.tax_percent}%</span>
                          )}
                        </label>
                        <label className="block min-w-0 md:px-2.5">
                          <span className={label}>Est. unit price<span className="sr-only"> of {name}</span></span>
                          {editable ? (
                            <input className={LINE_BOX} type="number" min="0" step="any" placeholder="-" value={line.est_unit_price} onChange={(e) => set(line.id, { est_unit_price: e.target.value })} />
                          ) : (
                            <span className="text-[12px] tabular-nums">{line.est_unit_price ? money(Number(line.est_unit_price)) : "—"}</span>
                          )}
                        </label>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </div>
          </SectionCard>
        </div>

        <div className={COLUMN_CARD}>
          <PrSummary
            total={total}
            rows={lines.map((line) => ({
              key: line.id,
              name: items.get(line.id)?.product_name || "",
              detail: items.get(line.id)?.specification,
              quantity: line.quantity,
              amount: editable ? lineAmount(line) : items.get(line.id)?.est_total || 0,
            }))}
          />

          {budget && <BudgetCheck budget={budget} />}

          <SectionCard icon={<FiGitBranch size={15} />} title="Procurement Process">
            <div className="space-y-4">
              <ProcessStep
                state="done"
                title="Purchase Request Raised"
                caption={`#${pr.purchase_number} ${pr.direct ? "was raised" : `has been raised against #${pr.pr_number}`}, ${when(pr.purchase_raised_at)}`}
              />
              <ProcessStep state={approvalStep.state} title={approvalStep.title} caption={approvalStep.caption} />
              <ProcessStep
                state={stage === "COMPLETED" ? "done" : stage === "APPROVED" ? "current" : "todo"}
                title="Create PO"
                caption={stage === "COMPLETED" ? "Ordered" : stage === "APPROVED" ? "Ready to order" : "After approval"}
                last
              />
            </div>
            {pr.is_procurement && (stage === "APPROVED" || stage === "COMPLETED") && (
              <Link href={`/procurement/desk/${pr.id}`} className={`${WHITE} mt-3 justify-center border border-slate-200`}>
                Quotations &amp; Orders
              </Link>
            )}
          </SectionCard>

          <Remarks
            pr={pr}
            value={remark}
            onChange={setRemark}
            onAdd={addRemark}
            inputRef={remarkBox}
            placeholder={pr.can_decide_purchase ? "Remarks for your decision (needed to reject)" : undefined}
          />
        </div>
      </div>

      {allocating && (
        <AllocateStockModal
          pr={pr}
          onClose={() => setAllocating(false)}
          onDone={(next) => {
            show(next);
            setAllocating(false);
          }}
        />
      )}

      <Modal isOpen={sent} onClose={() => setSent(false)} title="">
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <FiCheckCircle size={72} className="text-emerald-500" aria-hidden />
          <p className="text-[17px] font-semibold text-[#233353] dark:text-white">Successfully Submitted</p>
          <p className="text-[13px] text-[#777777]">Purchase Request has been sent for approval</p>
          <div className="mt-3 flex w-full flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => setSent(false)} className="h-10 flex-1 rounded-lg border border-slate-200 text-[13px] font-medium dark:border-[#17304a]">
              View Purchase Requisition
            </button>
            <Link href={`/procurement/requisitions/${pr.id}`} className={`${NAVY} !h-10 flex-1 justify-center`}>
              View Pre-Requisition Summary
            </Link>
          </div>
        </div>
      </Modal>
    </div>
  );
}
