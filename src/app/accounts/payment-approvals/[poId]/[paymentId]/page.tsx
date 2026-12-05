"use client";

/**
 * One PO instalment, in full, for accounts: what is being paid and how,
 * who submitted and approved it, what was recorded when it was paid (the
 * UTR or cheque, the day, the proof), the PO it belongs to with its whole
 * schedule, and its history - with the decision buttons for its stage.
 *
 * Accounts cannot open Purchase Orders, so the PO comes as its PDF
 * (Download PO), the way the Accounts Desk offers the sales order.
 * The server checks the page (purchase_order.read or .pay) and every action.
 */

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { AttachmentList } from "@/features/attachments/AttachmentList";
import { hasPermission } from "@/features/auth/utils/permissions";
import DownloadButton from "@/features/fulfilment/components/DownloadButton";
import {
  downloadPurchaseOrderPdfApi,
  errorDetail,
  getPaymentDetailApi,
  poPdfUnavailable,
  type PaymentDetail,
  type PaymentInstalment,
} from "@/features/procurement/api/procurement.api";
import { ActivityHistory } from "@/features/procurement/components/ApprovalAndActivity";
import DataList from "@/features/procurement/components/DataList";
import { DetailHeader } from "@/features/procurement/components/DetailParts";
import PaymentDecision, { howPaid, type Decision } from "@/features/procurement/components/PaymentDecision";
import { ErrorState, Field, Loading, Panel, PaymentStatusPill, ProcStatus, day, money, when } from "@/features/procurement/components/shared";

const BUTTON = "flex h-9 items-center rounded-lg px-3.5 text-[13px] font-medium";
const LINK = "font-medium text-[#233353] hover:underline dark:text-sky-300";

export default function PaymentDetailPage() {
  const { poId, paymentId } = useParams<{ poId: string; paymentId: string }>();
  const [p, setP] = useState<PaymentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<Decision | null>(null);
  const canOpenPo = hasPermission("purchase_order.read");

  const load = useCallback(async () => {
    setError(null);
    try {
      setP(await getPaymentDetailApi(poId, paymentId));
    } catch (failure) {
      setError(errorDetail(failure, "Could not load this payment."));
    }
  }, [poId, paymentId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorState text={error} onRetry={load} />;
  if (!p) return <Loading text="Loading the payment..." />;

  const po = p.purchase_order;
  const downloadPo = (
    <DownloadButton
      label="Download PO"
      download={() => downloadPurchaseOrderPdfApi(po.id, po.po_number)}
      unavailable={poPdfUnavailable(po.status)}
    />
  );
  const target = { ...p, purchase_order_id: po.id, po_number: po.po_number, vendor_name: po.vendor_name };

  return (
    <div className="space-y-5 pb-8">
      <DetailHeader
        back={{ href: "/accounts/payment-approvals", label: "Payment Approvals" }}
        title={`${po.po_number} · ${p.label}`}
        status={<PaymentStatusPill status={p.status} overdue={p.overdue} />}
        subtitle={`To ${po.vendor_name || "the vendor"}, ${p.percent}% of the PO`}
        actions={
          <>
            {downloadPo}
            {p.can_approve && p.status === "SUBMITTED" && (
              <>
                <button type="button" onClick={() => setActing("REJECT")} className={`${BUTTON} border border-rose-300 bg-white text-rose-600 hover:bg-rose-50 dark:bg-transparent`}>
                  Return
                </button>
                <button type="button" onClick={() => setActing("APPROVE")} className={`${BUTTON} bg-[#243454] text-white hover:bg-[#18243a]`}>
                  Approve
                </button>
              </>
            )}
            {p.can_approve && p.status === "APPROVED" && (
              <button type="button" onClick={() => setActing("MARK_PAID")} className={`${BUTTON} bg-emerald-600 text-white hover:bg-emerald-700`}>
                Mark Paid
              </button>
            )}
          </>
        }
        facts={[
          { label: "Amount", value: money(p.amount) },
          {
            label: "Due",
            value: (
              <>
                {day(p.due_date)}
                {p.overdue && <span className="ml-1.5 text-[12px] font-medium text-rose-600">Overdue</span>}
              </>
            ),
          },
          { label: "Paid by", value: howPaid(p) },
          { label: "Stage", value: p.stage },
          { label: "PO paid so far", value: `${money(po.paid)} of ${money(po.grand_total)}` },
        ]}
      />

      {p.status === "RETURNED" && p.returned_reason && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
          Returned by {p.returned_by_name || "accounts"}{p.returned_at ? ` on ${when(p.returned_at)}` : ""}: {p.returned_reason}
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <Panel title="Payment">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Instalment">{`${p.label} (${p.percent}%)`}</Field>
              <Field label="Amount">{money(p.amount)}</Field>
              <Field label="Due date">{day(p.due_date)}</Field>
              <Field label="Mode">{p.mode === "PDC" ? "Post-dated cheque" : "Bank transfer"}</Field>
              <Field label="Bank">{p.bank_name}</Field>
              {p.mode === "PDC" ? (
                <Field label="Cheque">{[p.cheque_number, p.cheque_date && `dated ${day(p.cheque_date)}`].filter(Boolean).join(", ")}</Field>
              ) : (
                <Field label="Transfer reference">{p.reference}</Field>
              )}
              <Field label="Submitted by">{p.submitted_by_name && `${p.submitted_by_name}, ${when(p.submitted_at)}`}</Field>
              <Field label="Approved by">{p.approved_by_name && `${p.approved_by_name}, ${when(p.approved_at)}`}</Field>
              <Field label="Remarks">{p.remarks}</Field>
            </div>
          </Panel>

          {p.status === "PAID" && (
            <Panel title="Paid">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="Paid on">{day(p.paid_on || p.paid_at)}</Field>
                <Field label="UTR or cheque number">{p.paid_reference}</Field>
                <Field label="Marked paid by">{p.paid_by_name && `${p.paid_by_name}, ${when(p.paid_at)}`}</Field>
              </div>
              <div className="mt-4">
                <p className="mb-1 text-[11px] text-[#777777] dark:text-slate-400">Proof of payment</p>
                <AttachmentList files={p.proof || []} empty="No proof was attached." />
              </div>
            </Panel>
          )}

          <Panel title={`Payment Schedule (${p.schedule.length})`}>
            <DataList<PaymentInstalment>
              dense
              rows={p.schedule}
              rowKey={(row) => row.id}
              rowHref={(row) => `/accounts/payment-approvals/${po.id}/${row.id}`}
              columns={[
                {
                  header: "Instalment",
                  primary: true,
                  cell: (row) => (
                    <Link href={`/accounts/payment-approvals/${po.id}/${row.id}`} className={row.id === p.id ? "font-semibold text-[#141414] dark:text-white" : LINK}>
                      {row.label}
                      {row.id === p.id && <span className="ml-1.5 text-[11px] font-normal text-[#777777]">(this one)</span>}
                    </Link>
                  ),
                },
                { header: "Due", nowrap: true, cell: (row) => day(row.due_date) },
                { header: "Amount", align: "right", nowrap: true, cell: (row) => money(row.amount) },
                { header: "Status", cell: (row) => <PaymentStatusPill status={row.status} /> },
              ]}
            />
          </Panel>

          {/* Its own card and heading, as on the PO page. */}
          <ActivityHistory rows={p.history} />
        </div>

        <aside className="space-y-5 xl:sticky xl:top-4 xl:self-start">
          <Panel title="Purchase Order" action={<ProcStatus status={po.status} />}>
            <div className="space-y-3">
              <Field label="PO number">
                {canOpenPo ? (
                  <Link href={`/procurement/purchase-orders/${po.id}`} className={LINK}>{po.po_number}</Link>
                ) : (
                  po.po_number
                )}
              </Field>
              <Field label="Requisition">{po.pr_number}</Field>
              <Field label="Vendor">{po.vendor_name}</Field>
              <Field label="Vendor GSTIN">{po.vendor_gstin}</Field>
              <Field label="Vendor address">{po.vendor_address}</Field>
              <Field label="PO total">{money(po.grand_total)}</Field>
              <Field label="Payment terms">{po.payment_terms}</Field>
              <Field label="Raised by">{po.created_by_name}</Field>
              {/* The whole PO - lines, addresses, terms - as accounts can see it. */}
              <div className="pt-1">{downloadPo}</div>
            </div>
          </Panel>
        </aside>
      </div>

      <PaymentDecision target={acting ? target : null} action={acting} onClose={() => setActing(null)} onDone={load} />
    </div>
  );
}
