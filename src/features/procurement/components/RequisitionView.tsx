"use client";

/* A requisition read-only: its details and lines. Shared by the PR detail
 * page and the procurement workspace, which adds its own panels around it.
 *
 * Details are grouped by what they answer, shown as the sales order's
 * "label: value" lines, and a field left blank is not shown at all - a grid
 * of dashes made the filled ones hard to find. */

import Link from "next/link";
import { ReactNode } from "react";

import type { Requisition, RequisitionItem } from "../api/procurement.api";
import DataList, { Totals, type Column } from "./DataList";
import { Panel, day, money } from "./shared";

type Entry = [label: string, value: ReactNode, wide?: boolean];

const filled = (entries: Entry[]) =>
  entries.filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== "—" && value !== false);

function Group({ title, entries }: { title?: string; entries: Entry[] }) {
  const shown = filled(entries);
  if (!shown.length) return null;
  return (
    <div>
      {title && (
        <p className="mb-4 border-b border-[#f3f3f3] pb-2 text-[13px] font-medium text-[#777777] dark:border-[#17304a] dark:text-slate-400">
          {title}
        </p>
      )}
      <dl className="grid grid-cols-1 gap-x-10 gap-y-3 md:grid-cols-2">
        {shown.map(([label, value, wide]) => (
          <div key={label} className={`flex items-start ${wide ? "md:col-span-2" : ""}`}>
            <dt className="w-[110px] shrink-0 text-[11px] text-[#777777] dark:text-slate-400">{label}:</dt>
            <dd className="min-w-0 whitespace-pre-line text-[11px] font-medium text-[#141414] [overflow-wrap:anywhere] dark:text-white">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** What was asked for, grouped; a field left blank is not shown. */
export function RequisitionDetails({ pr }: { pr: Requisition }) {
  return (
    <div className="space-y-6">
      <Group
        entries={[
          ["PR Number", pr.pr_number],
          ["Raised On", day(pr.pr_date)],
          ["Purchase Type", pr.purchase_type_label],
          ["Priority", pr.priority_label],
          ["Required By", day(pr.required_by)],
          ["Cost Center", pr.cost_center_code],
          [
            "Sales Order",
            pr.sales_order_id ? (
              <Link href={`/sales/orders/${pr.sales_order_id}`} className="text-[#233353] hover:underline dark:text-sky-300">
                {pr.sales_order_number}
              </Link>
            ) : null,
          ],
          ["Customer", pr.customer_name],
          ["Project Code", pr.project_code],
          ["Company", pr.company_name],
          ["Purpose", pr.purpose, true],
          ["Special Requirements", pr.special_requirements, true],
          ["Remarks", pr.remarks, true],
        ]}
      />
      <Group
        title="Delivery Details"
        entries={[
          ["Location", pr.delivery_location],
          ["Address", pr.delivery_address, true],
        ]}
      />
      <Group
        title="Requester Details"
        entries={[
          ["Requested By", pr.requester_name],
          ["Employee ID", pr.employee_id],
          ["Designation", pr.designation],
          ["Department", pr.department_name],
          ["Manager", pr.reporting_manager_name],
        ]}
      />
      <Group
        title="Budget and Vendor"
        entries={[
          ["Budget Code", pr.budget_code],
          ["Project Budget", pr.budget_available != null ? money(pr.budget_available) : null],
          ["Budgeted", pr.budgeted === true ? "Yes" : pr.budgeted === false ? "No" : null],
          ["Vendor", pr.preferred_vendor_name],
          ["Why This Vendor", pr.preferred_vendor_reason, true],
          ["Alternatives", pr.alternatives_considered, true],
        ]}
      />
    </div>
  );
}

export function RequisitionSummary({ pr }: { pr: Requisition }) {
  return (
    <Panel title="Details">
      <RequisitionDetails pr={pr} />
    </Panel>
  );
}

const SUB = "mt-0.5 block text-[11px] text-[#777777] dark:text-slate-400";

export function RequisitionLines({
  pr,
  action,
  showVendors,
}: {
  pr: Requisition;
  action?: (itemId: number) => ReactNode;
  /** Show who was asked to quote for each line (the procurement workspace). */
  showVendors?: boolean;
}) {
  /* A requisition carries no prices unless procurement raised it with some. */
  const priced = (pr.items || []).some((item) => item.est_unit_price != null && Number(item.est_unit_price) > 0);
  const columns: Column<RequisitionItem>[] = [
    {
      header: "Item",
      primary: true,
      width: "w-[30%]",
      cell: (item) => (
        <>
          <span className="font-medium">{item.line_no}. {item.product_name}</span>
          {[item.sku, item.brand, item.model].some(Boolean) && (
            <span className={SUB}>{[item.sku, item.brand, item.model].filter(Boolean).join(", ")}</span>
          )}
          {(item.specification || item.description) && (
            <span className="mt-0.5 block text-[12px] text-[#555555] dark:text-slate-300">{item.specification || item.description}</span>
          )}
        </>
      ),
    },
    {
      header: "Qty",
      nowrap: true,
      cell: (item) =>
        item.approved_quantity != null && item.approved_quantity !== Number(item.quantity) ? (
          <span title={item.quantity_change_reason || ""}>
            <s className="text-[#999999]">{item.quantity}</s> {item.approved_quantity} {item.uom}
            <span className="mt-0.5 block text-[11px] text-amber-600">Changed by procurement</span>
          </span>
        ) : (
          `${item.quantity} ${item.uom}`
        ),
    },
  ];
  if (showVendors) {
    columns.push({
      header: "Vendors asked",
      cell: (item) =>
        item.rfq_vendors?.length ? (
          <span className="text-[12px]">{item.rfq_vendors.map((v) => v.name).join(", ")}</span>
        ) : (
          <span className="text-[12px] text-[#999999]">None yet</span>
        ),
    });
  }
  if (priced) {
    columns.push(
      { header: "Est. Unit Price", align: "right", nowrap: true, cell: (item) => (item.est_unit_price != null ? money(Number(item.est_unit_price)) : "—") },
      { header: "Total", align: "right", nowrap: true, cell: (item) => <span className="font-medium">{money(item.est_total)}</span> },
    );
  }
  if (action) columns.push({ header: "", align: "right", cell: (item) => (item.id ? action(item.id) : null) });

  return (
    <Panel title={`Items (${pr.items?.length || 0})`}>
      <DataList
        dense
        rows={pr.items || []}
        columns={columns}
        rowKey={(item) => item.id ?? item.line_no ?? item.product_name}
        footer={priced ? <Totals rows={[{ label: "Estimated total", value: money(pr.estimated_total, pr.currency), strong: true }]} /> : undefined}
      />
    </Panel>
  );
}
