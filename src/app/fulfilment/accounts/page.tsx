"use client";

/**
 * The accounts desk.
 *
 * Everything waiting on accounts: orders the business coordinator has
 * processed, whose advance has to be confirmed before fulfilment starts,
 * and installed orders whose balance has to be settled before they close.
 * Approving an advance hands the order to production and keeps the
 * balance on the order; rejecting it puts the order on hold with the
 * reason.
 */

import {
  DeskOrder,
  getAccountsDeskApi,
  money,
} from "@/features/fulfilment/api/fulfilment.api";
import { useCallback } from "react";

import DeskBoard, { DeskDetailContext } from "@/features/fulfilment/components/DeskBoard";
import TaxInvoicePanel from "@/features/fulfilment/components/TaxInvoicePanel";
import { TaxInvoice } from "@/features/fulfilment/api/taxInvoice.api";
import { FiCreditCard, FiFileText, FiPackage } from "react-icons/fi";

import { Line, Panel } from "@/features/fulfilment/components/DeskPanels";
import OrderedLines from "@/features/fulfilment/components/OrderedLines";
import DownloadButton from "@/features/fulfilment/components/DownloadButton";
import {
  downloadProformaInvoicePdfApi,
  proformaInvoiceStatusLabel,
} from "@/features/proformaInvoices/api/proformaInvoices.api";
import { SALES_ORDER_STATUS, downloadSalesOrderPdfApi } from "@/features/salesOrders/api/salesOrders.api";
import { DeskWithHistory } from "@/features/fulfilment/components/DeskHistory";

export default function AccountsDeskPage() {
  /* Pending is the working queue; Approved and Rejected are what accounts
     already decided, so a verified advance can still be looked up. */
  return (
    <DeskWithHistory desk="accounts">
      <DeskBoard
        title="Accounts Desk"
        description="Confirm the money before an order moves, and close it when the balance is settled."
        load={getAccountsDeskApi}
        approveLabel={(order) =>
          order.status === SALES_ORDER_STATUS.READY ? "Send To Logistics" : "Verify Payment"
        }
        // The tax invoice step records no payment, so asks no date.
        askReceivedDate={(order) => order.status !== SALES_ORDER_STATUS.READY}
        // ₹0 advance received came in on no day; the balance always has one.
        // Paise only (₹0.1 to ₹0.9, left over from rounding) count as ₹0
        // received too; ₹1 or more needs the date.
        receivedDateOptional={(order) =>
          order.status !== SALES_ORDER_STATUS.INSTALLED && order.advance_received < 1
        }
        emptyNote="Every processed order has had its payment confirmed. New ones arrive here once the business coordinator processes them."
        detail={(order, context) =>
          order.status === SALES_ORDER_STATUS.READY ? (
            <InvoiceDetail key={order.id} order={order} context={context} />
          ) : (
            <PaymentDetail order={order} />
          )
        }
      />
    </DeskWithHistory>
  );
}

/* Ready orders: accounts raise the tax invoice (and e-way bill), then send
   the order to logistics. The button stays locked until both are done. */
function InvoiceDetail({ order, context }: { order: DeskOrder; context: DeskDetailContext }) {
  const { setAction } = context;
  const onChange = useCallback(
    (invoice: TaxInvoice | null) =>
      setAction({
        label: "Send To Logistics",
        blocked: !invoice
          ? "Generate the tax invoice first."
          : invoice.needs_eway_bill && !invoice.eway_bill_no
            ? "Generate or enter the e-way bill first."
            : null,
      }),
    [setAction],
  );

  return (
    <div className="space-y-6">
      {/* The latest PI stays in reach while the tax invoice is raised from it. */}
      <OrderDownloads order={order} />
      <ProformaInvoicePanel order={order} />
      <TaxInvoicePanel orderId={order.id} editable onChange={onChange} />
      <Panel title="Products & Order Items" icon={<FiPackage size={14} />}>
        <OrderedLines order={order} />
      </Panel>
    </div>
  );
}

/* The whole order, as approved, and its latest proforma invoice. */
function OrderDownloads({ order }: { order: DeskOrder }) {
  const invoice = order.proforma_invoice;
  return (
    <div className="flex flex-wrap gap-2">
      <DownloadButton
        label="Download Sales Order"
        download={() => downloadSalesOrderPdfApi(order.id, order.order_number)}
      />
      {invoice && (
        <DownloadButton
          label={invoice.pi_number ? `Download PI (${invoice.pi_number})` : "Download PI"}
          download={() => downloadProformaInvoicePdfApi(invoice.id, invoice.pi_number)}
        />
      )}
    </div>
  );
}

/* The latest proforma invoice of the order: what was invoiced and paid. */
function ProformaInvoicePanel({ order, showTerms = true }: { order: DeskOrder; showTerms?: boolean }) {
  const invoice = order.proforma_invoice;
  return (
    <Panel title="Proforma Invoice" icon={<FiFileText size={14} />}>
      {invoice ? (
        <>
          <Line label="Number" value={invoice.pi_number || `#${invoice.id}`} />
          <Line label="Status" value={proformaInvoiceStatusLabel(invoice.status)} />
          {showTerms && order.payment_terms && <Line label="Payment terms" value={order.payment_terms} />}
          <Line label="Invoiced" value={money(invoice.grand_total)} />
          <Line label="Paid" value={money(invoice.amount_paid)} />
          <Line label="Balance due" value={money(invoice.balance_due)} />
        </>
      ) : (
        <p className="text-[11px] text-[#777777] dark:text-slate-400">
          No proforma invoice has been raised against this order, so
          there is nothing for the payment to have come in against.
        </p>
      )}
    </Panel>
  );
}

function PaymentDetail({ order }: { order: DeskOrder }) {
  const shortfall = Math.max(0, order.advance_expected - order.advance_received);

  return (
    <div className="space-y-6">
      {/* The whole order, as approved, and the invoice it was paid
          against, for collecting the advance. */}
      <OrderDownloads order={order} />

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Panel title="Payment" icon={<FiCreditCard size={14} />}>
          {order.payment_terms && (
            <Line label="Payment terms" value={order.payment_terms} />
          )}
          <Line label="Order value" value={money(order.grand_total)} />
          <Line
            label={`Advance asked (${order.advance_percent}%)`}
            value={money(order.advance_expected)}
          />
          <Line
            label="Advance received"
            value={money(order.advance_received)}
            tone={order.advance_settled ? "good" : "warn"}
          />
          {shortfall > 0 && (
            <Line label="Short of the terms" value={money(shortfall)} tone="warn" />
          )}
          {/* Kept on the order once accounts verify, and shown on every
              screen after this one. */}
          <Line
            label="Balance after advance"
            value={money(order.grand_total - order.advance_received)}
          />
        </Panel>

        {/* Payment terms are in the Payment panel beside it. */}
        <ProformaInvoicePanel order={order} showTerms={false} />
      </div>

      <Panel title="Products & Order Items" icon={<FiPackage size={14} />}>
        <OrderedLines order={order} />
      </Panel>
    </div>
  );
}
