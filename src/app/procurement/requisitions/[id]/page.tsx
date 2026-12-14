"use client";

/**
 * One pre-requisition, as the design shows it: to the requester and their
 * manager, the approval and what has been allotted; to procurement, stock
 * allocation and raising the purchase requisition. What each button may do
 * is decided by the server (the can_* flags) and checked again when pressed.
 */

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiArrowLeft, FiCheck, FiEdit2, FiGitBranch, FiInfo, FiPlus, FiTruck, FiX } from "react-icons/fi";

import { ProcessStep, SectionCard } from "@/components/crm/DetailSections";
import FormPageHeader, { CancelButton } from "@/components/crm/FormPageHeader";
import { AttachmentList } from "@/features/attachments/AttachmentList";
import { hasPermission } from "@/features/auth/utils/permissions";
import {
  cancelRequisitionApi,
  decideRequisitionApi,
  errorDetail,
  getRequisitionApi,
  logRequisitionActivityApi,
  raisePurchaseApi,
  receiveGoodsApi,
  setProcurementStatusApi,
  type Requisition,
} from "@/features/procurement/api/procurement.api";
import AllocateStockModal from "@/features/procurement/components/AllocateStockModal";
import { ApprovalBanner } from "@/features/procurement/components/ApprovalAndActivity";
import {
  BudgetCheck,
  COLUMN_CARD,
  InfoColumns,
  ProjectInformation,
  QuantityList,
  Remarks,
  RequestedItems,
} from "@/features/procurement/components/PreRequisitionParts";
import RequisitionForm from "@/features/procurement/components/RequisitionForm";
import { ErrorState, Loading, StagePill, day } from "@/features/procurement/components/shared";
import { useUIStore } from "@/lib/store/ui.store";


/** Each acts at once, on what is written in Remarks. */
type Action = "APPROVE" | "RETURN" | "CANCEL" | "PROCUREMENT_CANCEL";
/** What needs a reason: rejecting, and procurement cancelling. The requester
 *  cancelling needs one too, unless it is only a draft (see ``decide``). */
const NEEDS_REASON: Action[] = ["RETURN", "PROCUREMENT_CANCEL"];
type StepState = "done" | "current" | "todo";

const WHITE = "flex h-9 items-center gap-1.5 rounded-lg bg-white px-3.5 text-[13px] font-medium text-[#141414] hover:bg-slate-50 dark:border dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200";
const NAVY = "flex h-9 items-center gap-1.5 rounded-lg bg-[#243454] px-3.5 text-[13px] font-medium text-white hover:bg-[#18243a] disabled:opacity-50";
const SMALL = "flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium";

/** Quotations or orders are under way, on the sourcing page. */
const SOURCING = ["QUOTATION_COLLECTION", "QUOTATIONS_RECEIVED", "COMPARISON_IN_PROGRESS", "PO_APPROVAL_PENDING", "PO_GENERATED", "ON_HOLD"];

/** The design's side "Process": procurement's five steps; the requester's
 *  and their manager's three, the last being the requester's own. */
function steps(pr: Requisition, procurement: boolean): { title: string; state: StepState; caption: string }[] {
  const approved = pr.status === "APPROVED";
  const allocated = Boolean(pr.allocated_at);
  const issues = pr.allocations || [];
  const issued = issues.length > 0 && issues.every((a) => a.issued);
  const done = pr.stage === "COMPLETED";
  /* The store's turn once the PR is raised, or when there is nothing to buy. */
  const buying = (pr.items || []).some((i) => (i.to_procure || 0) > 0);
  const withStore = issues.length > 0 && !issued && (Boolean(pr.purchase_number) || !buying);
  /* A cancelled request is going nowhere: nothing is in progress. */
  const live = pr.stage !== "CANCELLED";
  const step = (title: string, isDone: boolean, isCurrent: boolean, captions: [string, string, string]) => ({
    title,
    state: (isDone ? "done" : isCurrent && live ? "current" : "todo") as StepState,
    caption: isDone ? captions[2] : isCurrent ? captions[1] : captions[0],
  });

  const common = [
    step("Stock Check", allocated, approved && !allocated, ["After approval", "Procurement to check the stores", "Checked"]),
    step("Allocate Stock", allocated, false, ["Pending", "Pending", issues.length ? "Held in stock" : "Nothing from stock"]),
  ];
  if (!procurement) {
    const waiting = !allocated ? "Pending" : issued ? "Waiting for the rest to arrive" : "Waiting for the store to issue the stock";
    const received = pr.goods_received_at ? `Received ${day(pr.goods_received_at)}` : "Received";
    return [...common, step("Goods Received", done, Boolean(pr.can_receive), [waiting, "Confirm you have the goods", received])];
  }
  return [
    ...common,
    step("Raise PR", Boolean(pr.purchase_number) || (allocated && !buying), allocated && !pr.purchase_number && buying, ["Pending", "Raise the purchase requisition", pr.purchase_number || "Nothing to buy"]),
    step("Issue available Goods", issued, withStore, ["Pending", "With the store", "Issued"]),
    step("Receive & Issue Balance", done || pr.procurement_status === "COMPLETED", pr.purchase_status === "APPROVED" && !done, ["Pending", "Order and receive", "Done"]),
  ];
}

export default function RequisitionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { addToast } = useUIStore();

  const [pr, setPr] = useState<Requisition | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("edit"),
  );
  const [allocating, setAllocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [remark, setRemark] = useState("");
  const remarkBox = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setPr(await getRequisitionApi(id));
    } catch (failure) {
      setError(errorDetail(failure, "Could not load this requisition."));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  /* A purchase requisition raised on its own has no pre-requisition page. */
  const direct = Boolean(pr?.direct);
  useEffect(() => {
    if (direct) router.replace(`/procurement/requisitions/${id}/purchase`);
  }, [direct, id, router]);

  if (error) return <ErrorState text={error} onRetry={load} />;
  if (!pr || pr.direct) return <Loading text="Loading requisition..." />;
  if (editing && pr.can_edit) return <RequisitionForm existing={pr} />;

  const procurement = Boolean(pr.is_procurement) && pr.status === "APPROVED";
  const items = pr.items || [];
  const toBuy = items.filter((i) => (i.to_procure || 0) > 0);
  const allotted = items.filter((i) => (i.from_stock || 0) > 0);
  const approvals = (pr.approvals || []).filter((a) => a.stage !== "PURCHASE");

  const act = async (kind: Action, remarks: string) => {
    setBusy(true);
    try {
      if (kind === "CANCEL") setPr((await cancelRequisitionApi(pr.id, remarks)).data);
      else if (kind === "PROCUREMENT_CANCEL") {
        await setProcurementStatusApi(pr.id, "CANCELLED", remarks);
        await load();
      } else {
        setPr((await decideRequisitionApi(pr.id, kind, remarks)).data);
      }
      setRemark("");
      /* Named, so it is clear which request was decided. */
      const done = kind === "APPROVE" ? "approved." : kind === "RETURN" ? "rejected, and the requester has been told." : "cancelled.";
      addToast(`${pr.pr_number} ${done}`, "success");
    } catch {
      /* The reason is shown by the API client; what was written stays. */
    } finally {
      setBusy(false);
    }
  };

  /* No pop-up: approving, rejecting and cancelling take what is written in
     Remarks, and ask for it, with where to write it, when a reason is needed.
     Leaving a draft behind needs none: nothing was sent to anyone. */
  const decide = async (kind: Action) => {
    if (busy) return;
    const remarks = remark.trim();
    const needsReason = NEEDS_REASON.includes(kind) || (kind === "CANCEL" && pr.status !== "DRAFT");
    if (needsReason && !remarks) {
      remarkBox.current?.focus();
      return addToast(`Write the reason in Remarks, then press ${kind === "RETURN" ? "Reject" : "Cancel"}.`, "error");
    }
    await act(kind, remarks);
  };

  /* Goods Received: no pop-up, the remark is what is in Remarks. */
  const receive = async () => {
    setBusy(true);
    try {
      const answer = await receiveGoodsApi(pr.id, remark.trim() || undefined);
      setPr(answer.data);
      setRemark("");
      addToast(answer.message || "Goods received.", "success");
    } catch {
      /* the server's reason is shown by the API client; the remark stays */
    } finally {
      setBusy(false);
    }
  };

  const raise = async () => {
    setBusy(true);
    try {
      await raisePurchaseApi(pr.id);
      router.push(`/procurement/requisitions/${pr.id}/purchase`);
    } catch {
      /* the server's reason is shown by the API client */
      setBusy(false);
    }
  };

  const addRemark = async (remarks: string) => {
    try {
      setPr((await logRequisitionActivityApi(pr.id, "Note", remarks)).data);
      return true;
    } catch {
      return false; // the API client shows the server's reason
    }
  };

  const procurementOpen = procurement && pr.stage !== "CANCELLED" && pr.stage !== "COMPLETED";
  const closed = pr.stage === "COMPLETED" || pr.stage === "CANCELLED";
  /* The requester's own button, shown while the request is live. */
  const showReceive = Boolean(pr.is_requester) && !closed && (pr.status === "PENDING_APPROVAL" || pr.status === "APPROVED");

  return (
    <div className="min-h-full space-y-4 pb-8">
      <FormPageHeader
        title="Pre-Requisitions"
        parentLabel={
          <Link href="/procurement/requisitions" className="hover:text-[#233353] hover:underline dark:hover:text-sky-300">
            Pre-Requisite Order
          </Link>
        }
        currentLabel={`#${pr.pr_number}`}
        badge=""
        after={
          <>
            {/* "New" is procurement's word; the requester and manager see it as approved. */}
            <StagePill
              stage={
                pr.stage === "APPROVED" && pr.allocated_at && !pr.purchase_number
                  ? "ALLOTMENT"
                  : pr.stage === "NEW" && !pr.is_procurement && !hasPermission("procurement.read")
                    ? "APPROVED"
                    : pr.stage
              }
            />
            {pr.priority === "HIGH" || pr.priority === "URGENT" ? (
              <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-600 dark:bg-rose-950/30">High</span>
            ) : null}
          </>
        }
        actions={
          <>
            {!procurement && (
              <Link href="/procurement/requisitions" className={WHITE}>
                <FiArrowLeft size={13} /> Back to Requisitions
              </Link>
            )}
            {pr.can_edit && (
              <button type="button" onClick={() => setEditing(true)} className={NAVY}>
                <FiEdit2 size={13} /> {pr.status === "RETURNED" ? "Edit & Resubmit" : "Edit"}
              </button>
            )}
            {pr.can_cancel && <CancelButton onClick={() => decide("CANCEL")} />}
            {procurementOpen && pr.purchase_status !== "APPROVED" && <CancelButton onClick={() => decide("PROCUREMENT_CANCEL")} />}
            {pr.can_allocate && (
              <button type="button" onClick={() => setAllocating(true)} className={pr.allocated_at ? WHITE : NAVY}>
                {pr.allocated_at ? <FiEdit2 size={13} /> : <FiPlus size={13} />}
                {pr.allocated_at ? "Edit Allocation" : "Allocate Stock & Raise PR"}
              </button>
            )}
            {pr.can_raise_purchase && toBuy.length > 0 && (
              <button type="button" onClick={raise} disabled={busy} className={NAVY}>
                <FiPlus size={13} /> Raise PR
              </button>
            )}
            {pr.purchase_number && (
              <Link href={`/procurement/requisitions/${pr.id}/purchase`} className={NAVY}>
                View Purchase Requisition
              </Link>
            )}
            {showReceive && (
              <button
                type="button"
                disabled={!pr.can_receive || busy}
                onClick={receive}
                title={
                  pr.can_receive
                    ? undefined
                    : pr.allocated_at
                      ? "Available once the store has issued everything to you"
                      : "Available once procurement has allocated stock and the store has issued it"
                }
                className={`${NAVY} ${pr.can_receive ? "" : "!bg-slate-400"}`}
              >
                <FiTruck size={13} /> Goods Received
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <div className={COLUMN_CARD}>
          {pr.status === "PENDING_APPROVAL" && approvals.length > 0 && (
            <ApprovalBanner
              state="PENDING"
              heading={pr.can_decide ? undefined : "Waiting for approval"}
              reason={pr.can_decide ? `${pr.pr_number} needs to be approved before the items can be procured.` : undefined}
              steps={approvals.filter((a) => a.round === pr.approval_round)}
              requestedBy={pr.requester_name}
              requestedAt={pr.submitted_at}
              actions={
                pr.can_decide ? (
                  <>
                    <button type="button" disabled={busy} onClick={() => decide("RETURN")} className={`${SMALL} border border-rose-300 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:bg-transparent`}>
                      <FiX size={13} /> Reject
                    </button>
                    <button type="button" disabled={busy} onClick={() => decide("APPROVE")} className={`${SMALL} bg-[#273756] text-white hover:bg-[#18243a] disabled:opacity-50`}>
                      <FiCheck size={13} /> Approve Pre-Requisition
                    </button>
                  </>
                ) : undefined
              }
            />
          )}

          <SectionCard icon={<FiInfo size={15} />} title="Requester Information">
            <InfoColumns
              left={[
                ["Pre-Requisition ID", `#${pr.pr_number}`],
                ["Employee ID", pr.employee_id],
                ["Requester Name", pr.requester_name],
                ["Required by Date", day(pr.required_by)],
                ["Requisition Type", pr.purchase_type_label],
              ]}
              right={[
                ["Raised Date", day(pr.pr_date)],
                ["Location", pr.requester_location],
                ["Department", pr.department_name],
                ["Company Cost", pr.company_name],
              ]}
            />
          </SectionCard>

          <ProjectInformation pr={pr} />

          <RequestedItems items={items} />

          {/* Details only requests raised before this form, or by procurement, carry. */}
          {(pr.purpose || pr.delivery_location || pr.sales_order_number || (pr.attachments?.length ?? 0) > 0) && (
            <SectionCard icon={<FiInfo size={15} />} title="Other Details">
              <InfoColumns
                left={[
                  ["Purpose", pr.purpose],
                  ["Sales Order", pr.sales_order_number],
                ]}
                right={[
                  ["Delivery Location", pr.delivery_location],
                  ["Delivery Address", pr.delivery_address],
                ]}
              />
              {(pr.attachments?.length ?? 0) > 0 && <div className="mt-3"><AttachmentList files={pr.attachments || []} /></div>}
            </SectionCard>
          )}
        </div>

        <div className={COLUMN_CARD}>
          {procurement && !pr.allocated_at ? null : procurement ? (
            <>
              <QuantityList
                title="In stock Goods Allotted"
                empty="Nothing allotted from stock."
                rows={allotted.map((i) => ({ key: i.id!, name: i.product_name, detail: i.specification, quantity: i.from_stock || 0 }))}
              />
              <QuantityList
                title="Raising PR Against"
                empty="Everything is covered from stock."
                rows={toBuy.map((i) => ({ key: i.id!, name: i.product_name, detail: i.specification, quantity: i.to_procure || 0 }))}
              />
              {pr.budget && <BudgetCheck budget={pr.budget} />}
            </>
          ) : (
            <QuantityList
              title="Allotted Products"
              empty="Nothing allotted yet."
              rows={allotted.map((i) => ({ key: i.id!, name: i.product_name, detail: i.specification, quantity: i.from_stock || 0 }))}
            />
          )}

          <SectionCard icon={<FiGitBranch size={15} />} title="Process">
            <div className="space-y-4">
              {steps(pr, procurement).map((s, i, all) => (
                <ProcessStep key={s.title} state={s.state} title={s.title} caption={s.caption} last={i === all.length - 1} />
              ))}
            </div>
            {procurement && (SOURCING.includes(pr.procurement_status || "") || pr.purchase_status === "APPROVED") && (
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
            closed={closed}
            placeholder={
              pr.can_decide
                ? "Remarks for your decision (needed to reject)"
                : pr.can_receive
                  ? "Remarks with your confirmation (optional)"
                  : undefined
            }
          />
        </div>
      </div>

      {allocating && (
        <AllocateStockModal
          pr={pr}
          onClose={() => setAllocating(false)}
          onDone={(next) => {
            setPr(next);
            setAllocating(false);
          }}
        />
      )}
    </div>
  );
}
