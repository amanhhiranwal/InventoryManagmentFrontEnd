import api from "@/lib/axios";
import { salesOrderStatusLabel } from "@/features/salesOrders/api/salesOrders.api";

/* =========================================================
   FULFILMENT

   Where an order goes once the discount chain has cleared it. The
   business coordinator checks the advance and processes the order,
   accounts confirm the money arrived, production name the units and get
   the order ready, and logistics send it out.

   A desk only ever sees the orders waiting on it, and only the desk
   holding an order can move it on - the backend enforces both. Where an
   order has got to is shown on the sales order itself, so there is no
   separate tracking board here.
========================================================= */

export type DeskRole =
  "Business Coordinator" | "Accounts" | "Production Tech Head" | "Logistics";

/** One line of an order, as production name a serial per unit against it. */
export interface DeskLine {
  index: number;
  product: string;
  sku?: string | null;
  quantity: number;
}

/** One of the three documents logistics upload before dispatch. */
export interface DispatchDocument {
  kind: "invoice_copy" | "insurance_copy" | "docket_slip";
  label: string;
  uploaded: boolean;
  key?: string;
  name?: string;
  size?: number;
  type?: string;
}

/** What the shelf says about a serial production typed. */
export interface SerialCheck {
  serial: string;
  found: boolean;
  in_stock: boolean;
  product?: string | null;
  model_number?: string | null;
  matches_line?: boolean;
  message?: string | null;
  /** The store the ledger holds it in, when the ledger tracks it. */
  store?: string | null;
}

/** One number across the top of a desk. The backend decides which ones
    matter, so a new KPI does not need a frontend release. */
export interface Kpi {
  key: string;
  label: string;
  value: number;
  format: "count" | "currency" | "days";
  /** Colours the card when the number is one somebody should act on. */
  tone?: "warn" | "good";
  hint?: string;
}

/** Stock this order has already taken off the shelf, or put back. */
export interface StockMovement {
  product?: string | null;
  serial_number?: string | null;
  direction: "OUT" | "IN";
  quantity: number;
  stock_before: number;
  stock_after: number;
  actor?: string | null;
  created_at?: string | null;
}

/** One line of an order against what the shelf can cover. */
export interface StockLine {
  product: string;
  sku?: string | null;
  wanted: number;
  /** null when nothing in the catalogue matches the line at all. */
  available: number | null;
  short: boolean;
  known: boolean;
}

export interface DeskOrder {
  id: number;
  order_number?: string | null;
  customer_name: string;
  company_name?: string | null;
  state?: string | null;

  status: string;
  status_label: string;
  /** What this desk is being asked to confirm. */
  asks?: string | null;
  /** Where approving sends it. */
  approves_to?: string | null;

  grand_total: number;
  advance_percent: number;
  advance_expected: number;
  advance_received: number;
  outstanding_balance: number;
  /** The day accounts said the advance, and later the balance, came in. */
  advance_received_date?: string | null;
  balance_received_date?: string | null;
  /** Logistics' vehicle and driver, entered to mark it out for delivery. */
  delivery_vehicle_number?: string | null;
  delivery_driver_name?: string | null;
  /** Whether the advance on the invoice covers what was asked for. */
  advance_settled: boolean;

  order_date?: string | null;
  /** How long it has sat at this desk. */
  waiting_days: number;

  items: Record<string, unknown>[];
  payment_terms?: string | null;
  lines?: DeskLine[];
  documents?: DispatchDocument[];

  proforma_invoice?: {
    id: number;
    pi_number?: string | null;
    status: string;
    grand_total: number;
    amount_paid: number;
    balance_due: number;
  } | null;

  /** Raised by accounts once the order is ready; logistics work from it. */
  tax_invoice?: {
    id: number;
    invoice_number: string;
    invoice_date?: string | null;
    grand_total: number;
    needs_eway_bill: boolean;
    eway_bill_no?: string | null;
    vehicle_number?: string | null;
  } | null;

  /** Production and logistics desks only. */
  stock?: StockLine[];
  stock_short?: boolean;
  /** What this order has already moved. Empty until it is dispatched. */
  stock_movements?: StockMovement[];
}

export interface DeskQueue {
  role: DeskRole;
  stages: {
    status: string;
    label: string;
    asks: string;
    approves_to: string;
    count: number;
  }[];
  orders: DeskOrder[];
  kpis: Kpi[];
}

export const getAccountsDeskApi = async (): Promise<DeskQueue> => {
  const { data } = await api.get("/api/v1/fulfilment/accounts");
  return data.data;
};

/** One decision a desk already took on an order. */
export interface DeskDecision {
  id: number;
  order_id: number;
  order_number: string;
  customer_name?: string | null;
  company_name?: string | null;
  stage: string;
  /** Accounts decide on the advance or the balance; the other desks on a stage. */
  kind: "ADVANCE" | "BALANCE" | "STAGE";
  desk: string;
  vehicle_number?: string | null;
  driver_name?: string | null;
  decision: "APPROVED" | "REJECTED";
  action: string;
  remarks?: string | null;
  decided_by_name: string;
  decided_at?: string | null;
  grand_total: number;
  amount: number;
  received_date?: string | null;
  current_status: string;
}

/** The desks that keep a history of their decisions. */
export type HistoryDesk = "accounts" | "production" | "logistics";

/** What a desk moved on (APPROVED) or put on hold (REJECTED), newest first. */
export const getDeskHistoryApi = async (
  desk: HistoryDesk,
  decision: "APPROVED" | "REJECTED",
  page = 1,
  size = 50,
): Promise<{ rows: DeskDecision[]; total: number; page: number; size: number }> => {
  const { data } = await api.get(`/api/v1/fulfilment/${desk}/history`, {
    params: { decision, page, size },
  });
  return data.data;
};

export const getProductionDeskApi = async (): Promise<DeskQueue> => {
  const { data } = await api.get("/api/v1/fulfilment/production");
  return data.data;
};

export const getLogisticsDeskApi = async (): Promise<DeskQueue> => {
  const { data } = await api.get("/api/v1/fulfilment/logistics");
  return data.data;
};

/** The desk's call: send it on, or hold it with a reason. The coordinator
    sends the advance with it, production the serials. */
export const decideOrderApi = async (
  orderId: number,
  approve: boolean,
  remarks?: string,
  extra?: Record<string, unknown>,
): Promise<void> => {
  await api.put(`/api/v1/fulfilment/orders/${orderId}/decide`, {
    approve,
    remarks,
    ...(extra || {}),
  });
};

export const checkSerialApi = async (
  serial: string,
  orderId?: number,
  line?: number,
): Promise<SerialCheck> => {
  const { data } = await api.get("/api/v1/fulfilment/serials/check", {
    params: { serial, order_id: orderId, line },
    skipErrorToast: true,
  });
  return data.data;
};

/** Put an uploaded file on the order as one of the dispatch documents. */
export const attachDispatchDocumentApi = async (
  orderId: number,
  kind: DispatchDocument["kind"],
  file: { key?: string; name: string; size?: number; type?: string },
): Promise<void> => {
  await api.put(`/api/v1/fulfilment/orders/${orderId}/documents`, {
    kind,
    ...file,
  });
};

/** Indian grouping, as the rest of the CRM uses. */
export const money = (value?: number | null): string =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  })}`;

export function formatKpi(kpi: Kpi): string {
  if (kpi.format === "currency") return money(kpi.value);
  if (kpi.format === "days") {
    return kpi.value === 1 ? "1 day" : `${kpi.value} days`;
  }
  return Number(kpi.value).toLocaleString("en-IN");
}

/** A status as the rest of the app says it - PROCUREMENT reads "In
    Production", as on its status pill. */
export function stageLabel(status: string): string {
  return salesOrderStatusLabel(status);
}
