import api from "@/lib/axios";
import { downloadFile } from "@/lib/downloadFile";

/* =========================================================
   CANONICAL STATUSES

   Persisted values. Display labels live in SALES_ORDER_STATUS_LABEL.
========================================================= */

export const SALES_ORDER_STATUS = {
  DRAFT: "DRAFT",
  PENDING_APPROVAL: "PENDING_APPROVAL",
  CONFIRMED: "CONFIRMED",
  /** The business coordinator has accepted the advance. */
  ADVANCE_ACCEPTED: "ADVANCE_ACCEPTED",
  /** Processed by the business coordinator; with accounts to verify. */
  ORDER_PROCESSED: "ORDER_PROCESSED",
  PAYMENT_VERIFIED: "PAYMENT_VERIFIED",
  PROCUREMENT: "PROCUREMENT",
  READY: "READY",
  DISPATCHED: "DISPATCHED",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  DELIVERED: "DELIVERED",
  INSTALLED: "INSTALLED",
  ON_HOLD: "ON_HOLD",
  /** The old name for Dispatched. Orders raised before the fulfilment
      chain existed still carry it. */
  RELEASED: "RELEASED",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const;

export type SalesOrderStatus =
  (typeof SALES_ORDER_STATUS)[keyof typeof SALES_ORDER_STATUS];

/** The statuses a proforma invoice may be raised against, mirroring the
 *  server's own list. An order still waiting on its approval is not one
 *  of them: nothing is invoiced before the business has committed to it,
 *  and offering the button only to have the API refuse it is worse than
 *  not offering it. */
export const INVOICEABLE_ORDER_STATUSES: readonly string[] = [
  SALES_ORDER_STATUS.CONFIRMED,
  SALES_ORDER_STATUS.RELEASED,
  SALES_ORDER_STATUS.ON_HOLD,
  SALES_ORDER_STATUS.COMPLETED,
];

export function canRaiseInvoice(status?: string | null): boolean {
  return INVOICEABLE_ORDER_STATUSES.includes(String(status || ""));
}

/** The fulfilment chain in order, for the progress strip. */
export const SALES_ORDER_PIPELINE: SalesOrderStatus[] = [
  SALES_ORDER_STATUS.DRAFT,
  SALES_ORDER_STATUS.PENDING_APPROVAL,
  SALES_ORDER_STATUS.CONFIRMED,
  SALES_ORDER_STATUS.ADVANCE_ACCEPTED,
  SALES_ORDER_STATUS.ORDER_PROCESSED,
  SALES_ORDER_STATUS.PAYMENT_VERIFIED,
  SALES_ORDER_STATUS.PROCUREMENT,
  SALES_ORDER_STATUS.READY,
  SALES_ORDER_STATUS.DISPATCHED,
  SALES_ORDER_STATUS.OUT_FOR_DELIVERY,
  SALES_ORDER_STATUS.DELIVERED,
  SALES_ORDER_STATUS.INSTALLED,
  SALES_ORDER_STATUS.COMPLETED,
];

export const SALES_ORDER_STATUSES: SalesOrderStatus[] = [
  ...SALES_ORDER_PIPELINE,
  SALES_ORDER_STATUS.ON_HOLD,
  SALES_ORDER_STATUS.CANCELLED,
];

export const SALES_ORDER_STATUS_LABEL: Record<SalesOrderStatus, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending Approval",
  CONFIRMED: "Approved",
  ADVANCE_ACCEPTED: "Advance Accepted",
  ORDER_PROCESSED: "With Accounts",
  PAYMENT_VERIFIED: "Payment Verified",
  PROCUREMENT: "In Production",
  READY: "Ready To Dispatch",
  DISPATCHED: "Dispatched",
  OUT_FOR_DELIVERY: "Out For Delivery",
  DELIVERED: "Delivered",
  INSTALLED: "Installed",
  ON_HOLD: "On Hold",
  RELEASED: "Released",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

/** Mirrors SALES_ORDER_TRANSITIONS on the backend. */
export const SALES_ORDER_TRANSITIONS: Record<SalesOrderStatus, SalesOrderStatus[]> =
  {
    DRAFT: ["PENDING_APPROVAL", "CONFIRMED", "CANCELLED"],
    PENDING_APPROVAL: ["CONFIRMED", "DRAFT", "CANCELLED"],
    CONFIRMED: ["ADVANCE_ACCEPTED", "ON_HOLD", "CANCELLED"],
    ADVANCE_ACCEPTED: ["ORDER_PROCESSED", "ON_HOLD", "CANCELLED"],
    ORDER_PROCESSED: ["PAYMENT_VERIFIED", "ON_HOLD", "CANCELLED"],
    PAYMENT_VERIFIED: ["PROCUREMENT", "ON_HOLD", "CANCELLED"],
    PROCUREMENT: ["READY", "ON_HOLD", "CANCELLED"],
    READY: ["DISPATCHED", "ON_HOLD", "CANCELLED"],
    DISPATCHED: ["OUT_FOR_DELIVERY", "ON_HOLD", "CANCELLED"],
    OUT_FOR_DELIVERY: ["DELIVERED", "ON_HOLD", "CANCELLED"],
    DELIVERED: ["INSTALLED", "ON_HOLD", "CANCELLED"],
    INSTALLED: ["COMPLETED", "ON_HOLD", "CANCELLED"],
    RELEASED: ["DELIVERED", "COMPLETED", "ON_HOLD", "CANCELLED"],
    ON_HOLD: [...SALES_ORDER_PIPELINE, "RELEASED", "CANCELLED"],
    COMPLETED: [],
    CANCELLED: [],
  };

export function canTransitionSalesOrder(
  from: SalesOrderStatus,
  to: SalesOrderStatus,
): boolean {
  if (from === to) return true;
  return (SALES_ORDER_TRANSITIONS[from] || []).includes(to);
}

export function salesOrderStatusLabel(status?: string | null): string {
  if (!status) return "Draft";
  return SALES_ORDER_STATUS_LABEL[status as SalesOrderStatus] || status;
}

/** Statuses a given order may move to next, for action menus. */
export function nextSalesOrderStatuses(
  status?: string | null,
): SalesOrderStatus[] {
  const current = (status || SALES_ORDER_STATUS.DRAFT) as SalesOrderStatus;
  return SALES_ORDER_TRANSITIONS[current] || [];
}

/* =========================================================
   TYPES
========================================================= */

export interface SalesOrderItem {
  product_id?: string;
  item?: string;
  description?: string;
  rate?: number;
  price?: number;
  qty?: number;
  quantity_case?: number;
  quantity_kg_ltr?: number;
  discount?: number;
  tax_rate?: number;
  tax_amount?: number;
  line_total?: number;
  /** The warranty term quoted on this line, by name. */
  warranty_term?: string;
  /** What that cover added, as the server worked it out. Read-only. */
  warranty_uplift?: number;
  /** Sold above its list price: ``rate`` is the selling price and the line
      takes no discount. */
  marked_up?: boolean;
  /** AI taken on this Interactive Flat Panel; charged on the AI line. */
  ai?: boolean;
  /** The price list's figure, as the server read it. Read-only. */
  list_price?: number | null;
  /** Units on the shelf now, for the CEO, the Founder and a super admin
      reading one order. Absent for everybody else and for a line with no
      product behind it; never saved with the order. */
  instock?: number;
}

export interface SalesOrderModel {
  id: number;
  /** Whether this reader may download the sales order PDF: the raiser's
      AVP, the CEO, the Founder and Accounts. Only on the detail read. */
  can_download_pdf?: boolean;
  /** Whether this reader may change the order - the answer the server gives
      to every change: its creator, those above the creator and the person it is
      assigned to (while it is a draft) may; somebody let in only to read it (an
      approver deciding on it, a desk tracking it, the assignee once it has gone
      for approval) may not. Only on the detail read and the answers
      to a change; absent means "not said", which is not "no". */
  can_edit?: boolean;
  /** Whether this reader is shown stock beside the lines (CEO, Founder,
      super admin). Only on the detail read. */
  stock_visible?: boolean;
  /** Stock was meant to be shown but could not be read just now. */
  stock_unread?: boolean;
  /** Kept for compatibility with the existing table, which keys rows by _id. */
  _id: string;

  order_number?: string | null;
  sales_order_id?: string | null;
  opportunity_id?: number | null;

  status: SalesOrderStatus;

  customer_name: string;
  company_name?: string | null;
  customer_type?: string | null;
  state?: string | null;
  order_date?: string | null;

  /** Quotation this order was raised against. */
  quotation_id?: string | null;
  /** The customer's own purchase order reference and the date they raised it. */
  po_number?: string | null;
  po_date?: string | null;

  assigned_to?: string | null;
  sales_executive?: string | null;

  customer_information?: Record<string, unknown> | null;
  billing_address?: Record<string, unknown> | null;
  shipping_address?: Record<string, unknown> | null;

  items: SalesOrderItem[];

  total_amount?: number | null;
  discount_amount?: number | null;
  gst_amount?: number | null;
  grand_total?: number | null;

  taxable_amount?: number | null;
  orc_amount?: number | null;
  orc_percent?: number | null;
  orc_mode?: "AMOUNT" | "PERCENT" | null;
  orc_input?: number | null;
  discount_mode?: "AMOUNT" | "PERCENT" | null;
  discount_input?: number | null;
  freight_charges?: number | null;
  shifting_charges?: number | null;
  total_revenue?: number | null;
  installation_lumpsum?: number | null;
  gst_percent?: number | null;
  advance_received?: number | null;
  outstanding_balance?: number | null;

  aging_0_30?: number | null;
  aging_31_60?: number | null;
  aging_61_90?: number | null;
  aging_91_120?: number | null;
  aging_121_180?: number | null;
  aging_above_180?: number | null;

  remarks?: string | null;

  /** Share of the total expected up front, and the split it produces. Both
      amounts are derived server-side so they cannot drift from the total. */
  advance_percent?: number | null;
  advance_expected?: number | null;
  balance_expected?: number | null;

  commercial_terms?: string[] | null;
  payment_terms?: string | null;
  technical_notes?: string | null;
  attachments?: Array<{ name: string; size?: number; type?: string; key?: string }> | null;

  creator_id?: string | null;
  creator_name?: string | null;

  created_at?: string | null;
  updated_at?: string | null;
}

export interface CreateSalesOrderPayload {
  customer_name: string;

  order_number?: string;
  opportunity_id?: number | null;
  status?: SalesOrderStatus;

  company_name?: string;
  customer_type?: string;
  state?: string;
  order_date?: string;

  quotation_id?: string;
  po_number?: string;
  po_date?: string | null;

  assigned_to?: string;
  sales_executive?: string;

  customer_information?: Record<string, unknown>;
  billing_address?: Record<string, unknown>;
  shipping_address?: Record<string, unknown>;

  items?: SalesOrderItem[];

  /** Totals are recomputed server-side from the lines and charges below. */
  total_amount?: number;
  discount_amount?: number;
  gst_amount?: number;
  grand_total?: number;

  /** "AMOUNT" or "PERCENT" - the unit the figure below was typed in. */
  discount_mode?: "AMOUNT" | "PERCENT";
  orc_mode?: "AMOUNT" | "PERCENT";
  /** Raw values as entered. A discount here overrides the per-line total. */
  discount_input?: number | null;
  orc_input?: number;

  freight_charges?: number;
  shifting_charges?: number;
  installation_lumpsum?: number;
  gst_percent?: number;
  advance_received?: number;

  aging_0_30?: number;
  aging_31_60?: number;
  aging_61_90?: number;
  aging_91_120?: number;
  aging_121_180?: number;
  aging_above_180?: number;

  remarks?: string;

  advance_percent?: number;
  commercial_terms?: string[];
  payment_terms?: string;
  technical_notes?: string;
  attachments?: Array<{ name: string; size?: number; type?: string; key?: string }>;
}

export type UpdateSalesOrderPayload = Partial<
  Omit<CreateSalesOrderPayload, "status">
>;

/* =========================================================
   API
========================================================= */

export const getSalesOrdersApi = async (): Promise<SalesOrderModel[]> => {
  const { data } = await api.get("/api/v1/orders");
  return Array.isArray(data?.data) ? data.data : [];
};

/** One page of orders, searched and filtered by the server across every
    order the caller can see. */
export const getSalesOrdersPageApi = async (params: {
  page: number;
  size: number;
  search?: string;
  status?: string;
}): Promise<{
  orders: SalesOrderModel[];
  total: number;
  summary: Record<string, any>;
}> => {
  const search = params.search?.trim();

  const { data } = await api.get("/api/v1/orders", {
    params: {
      page: params.page,
      size: params.size,
      ...(search ? { search } : {}),
      ...(params.status ? { status: params.status } : {}),
    },
  });

  const orders = Array.isArray(data?.data) ? data.data : [];

  return {
    orders,
    total: Number(data?.total ?? orders.length),
    summary: data?.summary || {},
  };
};

/** One person a sales order can be assigned to. */
export interface OrderAssignee {
  id: string;
  name: string;
  /** The person signed in, who is who the form starts on. */
  is_me: boolean;
}

/**
 * Who this person can assign an order to: themselves and everyone below them
 * in the reporting line (everyone, for a super admin). The server checks a
 * posted Assigned To against this same list.
 */
export const getOrderAssigneesApi = async (): Promise<OrderAssignee[]> => {
  const { data } = await api.get("/api/v1/orders/assignees");
  return data.data || [];
};

export const getSalesOrderApi = async (
  id: number | string,
): Promise<SalesOrderModel> => {
  const { data } = await api.get(`/api/v1/orders/${id}`);
  return data.data;
};

export const createSalesOrderApi = async (
  payload: CreateSalesOrderPayload,
): Promise<SalesOrderModel> => {
  const { data } = await api.post("/api/v1/orders", payload);
  return data.data;
};

export const updateSalesOrderApi = async (
  id: number | string,
  payload: UpdateSalesOrderPayload,
): Promise<SalesOrderModel> => {
  const { data } = await api.put(`/api/v1/orders/${id}`, payload);
  return data.data;
};

export const updateSalesOrderStatusApi = async (
  id: number | string,
  status: SalesOrderStatus,
): Promise<SalesOrderModel> => {
  const { data } = await api.put(`/api/v1/orders/${id}/status`, { status });
  return data.data;
};

export const deleteSalesOrderApi = async (
  id: number | string,
): Promise<void> => {
  await api.delete(`/api/v1/orders/${id}`);
};

/* =========================================================
   ACTIVITY HISTORY
========================================================= */

export interface SalesOrderActivity {
  id: string;
  /** "order" or "opportunity" - which record the entry belongs to. The order
      detail page merges both so its timeline reads as one story. */
  source: "order" | "opportunity";
  action: string;
  description?: string | null;
  from_status?: string | null;
  to_status?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  created_at: string;
}

export const getSalesOrderActivitiesApi = async (
  id: number | string,
): Promise<SalesOrderActivity[]> => {
  const { data } = await api.get(`/api/v1/orders/${id}/activities`);
  return Array.isArray(data?.data) ? data.data : [];
};

export interface LogSalesOrderActivityPayload {
  /** Omitted for a note against the order; otherwise the status to move to. */
  status?: SalesOrderStatus;
  action?: string;
  remarks?: string;
}

export const logSalesOrderActivityApi = async (
  id: number | string,
  payload: LogSalesOrderActivityPayload,
): Promise<{ activity: SalesOrderActivity; order: SalesOrderModel }> => {
  const { data } = await api.post(`/api/v1/orders/${id}/activities`, payload);
  return data.data || data;
};

/** The reference a new order would take, for showing on the form.

    A preview, not a reservation: the number is only allocated when the
    order is written, so two people drafting at once will see the same one
    and whoever saves first keeps it. */
export const getNextOrderNumberApi = async (): Promise<string> => {
  const { data } = await api.get("/api/v1/orders/next-number");
  return data?.data?.order_number || "";
};

/** The sales order as a PDF, for the people allowed to download it. */
export const downloadSalesOrderPdfApi = (id: number | string, orderNumber?: string | null) =>
  downloadFile(`/api/v1/orders/${id}/pdf`, `Sales_Order_${orderNumber || `SO-${id}`}.pdf`);
