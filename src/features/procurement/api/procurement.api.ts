/* Procurement: requisitions, approvals, the procurement desk, vendors,
 * quotations, purchase orders, their approval and payment.
 *
 * Every rule - who may approve, what may be edited, the arithmetic - is
 * the server's. These calls carry what the screens send and read back
 * what the server decided. */

import api from "@/lib/axios";
import type { StoredAttachment } from "@/features/attachments/attachments.api";

export interface Option {
  value: string;
  label: string;
}

export interface ActivityRow {
  id: number;
  entity_type: string;
  action: string;
  previous_value?: Record<string, unknown> | null;
  new_value?: Record<string, unknown> | null;
  remarks?: string | null;
  actor_name?: string | null;
  created_at?: string | null;
}

// ------------------------------------------------------------------
// Masters
// ------------------------------------------------------------------
export interface Department {
  id: number;
  name: string;
  code?: string | null;
  head_user_id?: string | null;
  head_name?: string | null;
  is_active: boolean;
  members?: number;
}

/** A company of the group: who a purchase is for. */
export interface CompanyOption {
  id: string;
  name: string;
}

/** A typed-in delivery address, as its parts. */
export interface AddressParts {
  line1: string;
  line2: string;
  city: string;
  state: string;
  pincode: string;
  /** Missing on addresses saved before the country was asked for. */
  country?: string;
}

/** A warehouse a requisition can be delivered to. */
export interface DeliveryWarehouse {
  id: string;
  name: string;
  company_id: string;
  company_name: string;
  address: string;
  parts: AddressParts;
}

export interface ApprovalMatrix {
  bands: { upto: number | null; steps: string[]; labels: string[] }[];
  limits: number[];
  /** What a band's approvers can be: the four form steps, then roles. */
  options: { value: string; label: string }[];
}

/** One band as the matrix page edits it. The last band has no ceiling. */
export interface MatrixBandInput {
  upto: number | null;
  steps: string[];
}

export const getDepartmentsApi = async (active = false): Promise<Department[]> =>
  (await api.get("/api/v1/departments", { params: { active } })).data.data;
export const saveDepartmentApi = async (payload: Partial<Department>, id?: number) =>
  id
    ? (await api.put(`/api/v1/departments/${id}`, payload)).data
    : (await api.post("/api/v1/departments", payload)).data;
export const deleteDepartmentApi = async (id: number) =>
  (await api.delete(`/api/v1/departments/${id}`)).data;

/** What a vendor supplies, from Masters > Product Categories. */
export interface ProductCategory {
  id: number;
  name: string;
  is_active: boolean;
}

export const getProductCategoriesApi = async (active = true): Promise<ProductCategory[]> =>
  (await api.get("/api/v1/product-categories", { params: { active } })).data.data;
export const saveProductCategoryApi = async (payload: Partial<ProductCategory>, id?: number) =>
  id
    ? (await api.put(`/api/v1/product-categories/${id}`, payload)).data
    : (await api.post("/api/v1/product-categories", payload)).data;
export const deleteProductCategoryApi = async (id: number) =>
  (await api.delete(`/api/v1/product-categories/${id}`)).data;

/** A GSTIN checked offline on the server: format, state code, PAN and
    check digit. ``live`` says whether the registration status was looked
    up (it needs a GST Suvidha Provider account). */
export interface GstinCheck {
  gstin: string;
  valid: boolean;
  reason: string;
  state?: string | null;
  state_code?: string;
  pan?: string;
  live: { status: "not_configured" | "not_checked" | string; detail?: string };
}

export const verifyGstinApi = async (gstin: string): Promise<GstinCheck> =>
  (await api.get("/api/v1/gst/verify", { params: { gstin }, skipErrorToast: true })).data.data;

/** The bank branch behind an IFSC (Razorpay's IFSC service, via the server). */
export interface IfscBranch {
  ifsc: string;
  bank: string;
  branch: string;
  address: string;
  city: string;
  district: string;
  state: string;
  micr: string;
}

export const lookupIfscApi = async (ifsc: string): Promise<IfscBranch> =>
  (await api.get(`/api/v1/ifsc/${encodeURIComponent(ifsc)}`, { skipErrorToast: true })).data.data;

export const getApprovalMatrixApi = async (): Promise<ApprovalMatrix> =>
  (await api.get("/api/v1/procurement/approval-matrix")).data.data;
export const saveApprovalMatrixApi = async (bands: MatrixBandInput[]): Promise<ApprovalMatrix> =>
  (await api.put("/api/v1/procurement/approval-matrix", { bands })).data.data;

// ------------------------------------------------------------------
// Requisitions
// ------------------------------------------------------------------
export interface RequisitionItem {
  id?: number;
  line_no?: number;
  /** On a full record: held or issued from stock, and what is to be bought. */
  from_stock?: number;
  to_procure?: number;
  effective_quantity?: number;
  delivery_location_id?: string | null;
  delivery_location?: string | null;
  delivery_address?: string | null;
  /** For "Others": the address as typed, in parts. */
  delivery_parts?: AddressParts | null;
  /** The address field by field: as typed in, or from the warehouse's record. */
  delivery_fields?: AddressParts | null;
  product_name: string;
  sku?: string | null;
  category?: string | null;
  brand?: string | null;
  model?: string | null;
  description?: string | null;
  specification?: string | null;
  uom: string;
  quantity: number | string;
  approved_quantity?: number | null;
  quantity_change_reason?: string | null;
  est_unit_price?: number | string | null;
  tax_percent?: number | string | null;
  est_total?: number;
  required_date?: string | null;
  preferred_vendor_id?: number | null;
  /** Vendors procurement asked to quote for this line. */
  rfq_vendor_ids?: number[];
  rfq_vendors?: { id: number; name: string }[];
  remarks?: string | null;
  attachments?: StoredAttachment[];
}

export interface ApprovalStepRow {
  id: number;
  /** "PURCHASE" for a step of the purchase requisition's approval. */
  stage?: string | null;
  round: number;
  level: number;
  step: string;
  step_label: string;
  approver_label: string;
  decision: string;
  decided_by_name?: string | null;
  decided_at?: string | null;
  remarks?: string | null;
}

export interface Project {
  id: number;
  project_code: string;
  name: string;
  company_id?: string | null;
  company_name?: string | null;
  budget: number | null;
  is_active?: boolean;
  created_at: string | null;
}

export interface Allocation {
  requisition_item_id: number;
  quantity: number;
  doc_number: string;
  warehouse_name: string;
  issued: boolean;
}

export type RequisitionStage = "NEW" | "DRAFT" | "PENDING" | "APPROVED" | "COMPLETED" | "REJECTED" | "CANCELLED";

export interface Requisition {
  id: number;
  stage: RequisitionStage;
  requester_email?: string | null;
  requester_location?: string | null;
  project_id?: number | null;
  project?: Project | null;
  allocated_at?: string | null;
  allocations?: Allocation[];
  budget?: { allotted: number; used_by_others: number; this_purchase: number; left: number } | null;
  purchase_number?: string | null;
  purchase_status?: "DRAFT" | "PENDING_APPROVAL" | "RETURNED" | "APPROVED" | "REJECTED" | null;
  purchase_raised_name?: string | null;
  purchase_raised_at?: string | null;
  purchase_submitted_at?: string | null;
  purchase_approved_at?: string | null;
  is_procurement?: boolean;
  can_allocate?: boolean;
  can_raise_purchase?: boolean;
  can_edit_purchase?: boolean;
  can_decide_purchase?: boolean;
  can_create_po?: boolean;
  /** The person who asked for the goods, who alone confirms them. */
  is_requester?: boolean;
  can_receive?: boolean;
  goods_received_at?: string | null;
  goods_received_name?: string | null;
  /** Where its purchase requisition stands, on the Purchase Requisition list. */
  purchase_stage?: "DRAFT" | "PENDING" | "APPROVED" | "COMPLETED" | "CANCELLED" | null;
  /** A purchase requisition raised without a pre-requisition. */
  direct?: boolean;
  pr_number: string;
  pr_date: string;
  requested_by: string;
  requester_name: string;
  employee_id?: string | null;
  designation?: string | null;
  department_id?: number | null;
  department_name?: string | null;
  /** The department's code. */
  cost_center_code?: string | null;
  company_id?: string | null;
  company_name?: string | null;
  reporting_manager_name?: string | null;
  purchase_type: string;
  purchase_type_other?: string | null;
  purchase_type_label: string;
  priority_label: string;
  priority: string;
  required_by?: string | null;
  currency: string;
  sales_order_id?: number | null;
  sales_order_number?: string | null;
  customer_name?: string | null;
  project_code?: string | null;
  linked_record?: string | null;
  delivery_location?: string | null;
  delivery_location_id?: string | null;
  delivery_address?: string | null;
  purpose?: string | null;
  remarks?: string | null;
  budget_code?: string | null;
  budget_available?: number | null;
  budgeted?: boolean | null;
  preferred_vendor_id?: number | null;
  preferred_vendor_name?: string | null;
  preferred_vendor_reason?: string | null;
  alternatives_considered?: string | null;
  special_requirements?: string | null;
  attachments: StoredAttachment[];
  estimated_total: number;
  status: string;
  approval_round: number;
  submitted_at?: string | null;
  approved_at?: string | null;
  resubmitted: boolean;
  procurement_status?: string | null;
  procurement_since?: string | null;
  assigned_to?: string | null;
  assigned_name?: string | null;
  item_count: number;
  pending_days: number;
  pending_since_days?: number;
  overdue?: boolean;
  waiting_on?: ApprovalStepRow | null;
  can_edit?: boolean;
  can_cancel?: boolean;
  can_decide?: boolean;
  items?: RequisitionItem[];
  approvals?: ApprovalStepRow[];
  procurement_remarks?: string | null;
  internal_notes?: { text: string; by: string; at: string }[];
  activity?: ActivityRow[];
  created_at?: string | null;
  /** On the approver's history: their own latest decision on this PR. */
  my_decision?: string | null;
  my_step_label?: string | null;
  my_decided_at?: string | null;
  my_remarks?: string | null;
}

export interface RequisitionMeta {
  /** Stock, Project, Production: what an employee may raise. */
  pre_requisition_types: Option[];
  /** ``used`` is what other purchase requisitions already hold of the budget. */
  projects: (Project & { used?: number })[];
  purchase_types: Option[];
  priorities: Option[];
  departments: Department[];
  /** The companies this person may buy for, and their warehouses. */
  companies: CompanyOption[];
  warehouses: DeliveryWarehouse[];
  matrix: ApprovalMatrix;
  /** The number a new pre-requisition would get. A preview: whoever saves
   *  first gets it, and the saved message says which was given. */
  next_number?: string;
  me: {
    id: string | null;
    name: string;
    employee_id?: string | null;
    designation?: string | null;
    department_id?: number | null;
    department_name?: string | null;
    location?: string | null;
    reporting_manager_id?: string | null;
    reporting_manager_name?: string | null;
    /** The Pre-Requisitions tick (or no role at all): may raise one. */
    can_raise?: boolean;
  };
}

export type RequisitionPayload = Record<string, unknown> & { submit?: boolean };

export const getRequisitionMetaApi = async (): Promise<RequisitionMeta> =>
  (await api.get("/api/v1/purchase-requisitions/meta")).data.data;
export const getMyRequisitionsApi = async (params: Record<string, unknown>) =>
  (await api.get("/api/v1/purchase-requisitions/mine", { params })).data as {
    data: Requisition[];
    total: number;
    /** By tab: ALL, NEW, DRAFT, PENDING, COMPLETED, REJECTED. */
    counts: Record<string, number>;
    /** Whose list this is: their own, procurement's, or everyone's. */
    scope: "mine" | "procurement" | "all";
    summary: {
      total: number;
      this_month: number;
      last_month: number;
      inhouse_units: number;
      pending: number;
      completed: number;
    };
  };
export const requisitionProductsApi = async (companyId: string, search: string) =>
  (await api.get("/api/v1/purchase-requisitions/products", { params: { company_id: companyId, search } })).data
    .data as { sku: string; name: string; specification?: string | null; category?: string | null; unit?: string | null }[];

export const getProjectsApi = async (): Promise<Project[]> => (await api.get("/api/v1/projects")).data.data;
export const saveProjectApi = async (body: Record<string, unknown>, id?: number) =>
  (id ? await api.put(`/api/v1/projects/${id}`, body) : await api.post("/api/v1/projects", body)).data.data as Project;
export const deleteProjectApi = async (id: number) => (await api.delete(`/api/v1/projects/${id}`)).data;

type Answer = { data: Requisition; message?: string };
export const allocateStockApi = async (
  id: number,
  body: { warehouse_id: string | null; remarks: string; lines: { requisition_item_id: number; quantity: number; serials: string[] }[] },
): Promise<Answer> => (await api.post(`/api/v1/procurement/requisitions/${id}/allocation`, body)).data;
export const raisePurchaseApi = async (id: number): Promise<Answer> =>
  (await api.post(`/api/v1/procurement/requisitions/${id}/purchase`)).data;
export const savePurchaseApi = async (id: number, items: Record<string, unknown>[]): Promise<Answer> =>
  (await api.put(`/api/v1/procurement/requisitions/${id}/purchase`, { items })).data;
export const submitPurchaseApi = async (id: number, remarks?: string): Promise<Answer> =>
  (await api.post(`/api/v1/procurement/requisitions/${id}/purchase/submit`, { remarks })).data;
export const getPurchaseRequisitionsApi = async (params: Record<string, unknown>) =>
  (await api.get("/api/v1/procurement/purchase-requisitions", { params })).data as {
    data: Requisition[];
    total: number;
    /** "all" for procurement; "approver": only what has been put to them. */
    scope: "all" | "approver";
    /** By tab: ALL, DRAFT, PENDING, APPROVED, COMPLETED. */
    counts: Record<string, number>;
    summary: {
      total: number;
      this_month: number;
      last_month: number;
      draft_value: number;
      pending: number;
      approved: number;
    };
  };
/** Add Purchase Requisition, or change a draft of one (``id``). */
export const savePurchaseRequisitionApi = async (payload: RequisitionPayload, id?: number) =>
  (id
    ? await api.put(`/api/v1/procurement/purchase-requisitions/${id}`, payload)
    : await api.post("/api/v1/procurement/purchase-requisitions", payload)
  ).data as { data: Requisition; message: string };
export const decidePurchaseApi = async (id: number, decision: "APPROVE" | "REJECT", remarks: string): Promise<Answer> =>
  (await api.post(`/api/v1/purchase-requisitions/${id}/purchase/decision`, { decision, remarks })).data;
export const getApprovalQueueApi = async (): Promise<{
  /** Purchase requisitions waiting on this person. */
  purchases: Requisition[];
  decided: Requisition[];
  purchase_orders: PurchaseOrder[];
}> =>
  (await api.get("/api/v1/purchase-requisitions/approvals")).data.data;
export const getRequisitionApi = async (id: number | string): Promise<Requisition> =>
  (await api.get(`/api/v1/purchase-requisitions/${id}`)).data.data;
export const createRequisitionApi = async (payload: RequisitionPayload) =>
  (await api.post("/api/v1/purchase-requisitions", payload)).data as { data: Requisition; message: string };
export const updateRequisitionApi = async (id: number, payload: RequisitionPayload) =>
  (await api.put(`/api/v1/purchase-requisitions/${id}`, payload)).data as { data: Requisition; message: string };
/** ``budget`` is the manager recording, when approving, what it is charged to. */
export const decideRequisitionApi = async (
  id: number,
  decision: string,
  remarks?: string,
  budget?: { budget_code?: string | null; budget_available?: number | null; budgeted?: boolean | null },
) =>
  (await api.post(`/api/v1/purchase-requisitions/${id}/decision`, { decision, remarks, ...(budget || {}) })).data as {
    data: Requisition;
    message: string;
  };
/** + Log Activity: a dated entry with remarks on a requisition or a PO. */
export const logRequisitionActivityApi = async (id: number, activity: string, remarks: string) =>
  (await api.post(`/api/v1/purchase-requisitions/${id}/activity`, { activity, remarks })).data as {
    data: Requisition;
    message: string;
  };
export const logPurchaseOrderActivityApi = async (id: number, activity: string, remarks: string) =>
  (await api.post(`/api/v1/purchase-orders/${id}/activity`, { activity, remarks })).data as {
    data: PurchaseOrder;
    message: string;
  };
/** Goods Received: the requester confirming the goods, which closes the request. */
export const receiveGoodsApi = async (id: number, remarks?: string) =>
  (await api.post(`/api/v1/purchase-requisitions/${id}/received`, { remarks })).data as {
    data: Requisition;
    message: string;
  };
export const cancelRequisitionApi = async (id: number, remarks?: string) =>
  (await api.post(`/api/v1/purchase-requisitions/${id}/cancel`, { remarks })).data as { data: Requisition };
/** A sales order a requisition can be raised against, with its products. */
export interface SalesOrderOption {
  id: number;
  order_number: string;
  customer_name: string;
  order_date: string | null;
  lines: {
    product_name: string;
    sku: string;
    model: string;
    specification: string;
    uom: string;
    quantity: number | string | null;
  }[];
}
export const salesOrderOptionsApi = async (search: string, customer?: string) =>
  (await api.get("/api/v1/purchase-requisitions/sales-orders", { params: { search, customer } })).data
    .data as SalesOrderOption[];
export const salesCustomerOptionsApi = async (search: string) =>
  (await api.get("/api/v1/purchase-requisitions/sales-customers", { params: { search } })).data.data as {
    name: string;
    orders: number;
  }[];
export const vendorOptionsApi = async () =>
  (await api.get("/api/v1/purchase-requisitions/vendor-options")).data.data as {
    id: number;
    name: string;
    vendor_code: string;
  }[];

// ------------------------------------------------------------------
// Sourcing a requisition: quotations and orders
// ------------------------------------------------------------------
export interface ProcurementMeta {
  procurement_statuses: string[];
  manual_statuses: string[];
  purchase_types: Option[];
  priorities: Option[];
  quotation_statuses: string[];
  manual_quotation_statuses: string[];
  compliance: string[];
  payment_terms: Option[];
  credit_day_options: Record<string, number[]>;
  payment_modes: Option[];
  permissions: Record<string, boolean>;
}

export interface Workspace extends Requisition {
  quotations: Quotation[];
  /** How much of each line is on live POs, by requisition item id: a line may be split across vendors. */
  ordered_quantities?: Record<string, number>;
  /** How much of each line is issued, or about to be, from stock. */
  issued_quantities?: Record<string, number>;
  collections: {
    reference: string;
    vendors: string[];
    lines: { item: string; vendors: string[] }[];
    notes?: string;
    started_by_name?: string;
    created_at?: string;
  }[];
  purchase_orders: PurchaseOrder[];
  /** Lines already on a live (not cancelled) PO. */
  ordered_item_ids: number[];
}

export const getProcurementMetaApi = async (): Promise<ProcurementMeta> =>
  (await api.get("/api/v1/procurement/meta")).data.data;
export const getExecutivesApi = async () =>
  (await api.get("/api/v1/procurement/executives")).data.data as { id: string; name: string; email: string }[];
export const getWorkspaceApi = async (id: number | string): Promise<Workspace> =>
  (await api.get(`/api/v1/procurement/requisitions/${id}`)).data.data;

const desk = async (id: number, path: string, payload: unknown, method: "post" | "put" = "post") =>
  (await api[method](`/api/v1/procurement/requisitions/${id}/${path}`, payload)).data as {
    data: Workspace;
    message: string;
  };

export const assignRequisitionApi = (id: number, user_id: string, remarks?: string) =>
  desk(id, "assign", { user_id, remarks });
export const addNoteApi = (id: number, note: string) => desk(id, "notes", { note });
export const setProcurementRemarksApi = (id: number, remarks: string) => desk(id, "remarks", { remarks }, "put");
export const setProcurementStatusApi = (id: number, status: string, remarks?: string) =>
  desk(id, "status", { status, remarks });
/** Which vendors are asked to quote for which lines: {line id: [vendor ids]}. */
export const requestQuotationsApi = (id: number, item_vendors: Record<number, number[]>, notes?: string) =>
  desk(id, "collection", { item_vendors, notes });
export const changeQuantityApi = (id: number, itemId: number, quantity: number | null, reason: string) =>
  desk(id, `items/${itemId}/quantity`, { quantity, reason }, "put");

// ------------------------------------------------------------------
// Vendors
// ------------------------------------------------------------------
export interface Vendor {
  id: number;
  vendor_code: string;
  name: string;
  vendor_type?: string | null;
  /** What the type is, when it is "Other". */
  vendor_type_other?: string | null;
  constitution?: string | null;
  trade_name?: string | null;
  established_on?: string | null;
  /** Registered or Un-registered. */
  registration_type?: string | null;
  country?: string | null;
  cheque_number?: string | null;
  created_by_name?: string | null;
  contact_person?: string | null;
  designation?: string | null;
  mobile?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pin_code?: string | null;
  gstin?: string | null;
  pan?: string | null;
  /** An un-registered vendor's Aadhaar: the last four digits are all that is sent. */
  aadhaar_last4?: string | null;
  bank_name?: string | null;
  account_holder?: string | null;
  account_number?: string | null;
  ifsc?: string | null;
  branch?: string | null;
  bank_address?: string | null;
  /** Current, CC (cash credit) or OD (overdraft). */
  account_type?: string | null;
  micr?: string | null;
  bank_pin?: string | null;
  website?: string | null;
  coi_number?: string | null;
  registration_no?: string | null;
  product_categories: string[];
  brands: string[];
  payment_terms?: string | null;
  /** The usual terms as chosen on the form (the same choices as a PO's). */
  payment_term_type?: string | null;
  advance_percent?: number | null;
  payment_mode?: string | null;
  credit_days?: number | null;
  freight_terms?: string | null;
  lead_time_days?: number | null;
  warranty_terms?: string | null;
  documents: {
    gst?: StoredAttachment;
    pan?: StoredAttachment;
    aadhaar?: StoredAttachment;
    bank?: StoredAttachment;
    msme?: StoredAttachment;
    other?: StoredAttachment[];
  };
  status: string;
  usable: boolean;
  documents_verified: boolean;
  verified_at?: string | null;
  approved_at?: string | null;
  remarks?: string | null;
  created_at?: string | null;
  performance?: {
    quotations: number;
    selected: number;
    win_rate: number | null;
    purchase_orders: number;
    po_value: number;
    on_time_delivery: number | null;
    quality_acceptance: number | null;
    note: string;
  };
  quotations?: Quotation[];
  purchase_orders?: PurchaseOrder[];
  activity?: ActivityRow[];
}

export const getVendorsApi = async (params: Record<string, unknown>) =>
  (await api.get("/api/v1/vendors", { params })).data as {
    data: Vendor[];
    total: number;
    counts: Record<string, number>;
    vendor_types: string[];
    statuses: string[];
    summary: VendorSummary;
  };

/** The Vendors KPI row, across every vendor (not the page on screen). */
export interface VendorSummary {
  total: number;
  /** Whose documents have been verified. */
  verified: number;
}
/** Add From Excel: the sheet's rows, each checked by the server; the ones it skipped come back with why. */
export const importVendorsApi = async (vendors: Record<string, string>[]) =>
  (await api.post("/api/v1/vendors/bulk", { vendors })).data.data as {
    created: number;
    total: number;
    skipped: { row: number; name: string; reason: string }[];
  };
export const getVendorApi = async (id: number | string): Promise<Vendor> =>
  (await api.get(`/api/v1/vendors/${id}`)).data.data;
export const saveVendorApi = async (payload: Record<string, unknown>, id?: number) =>
  (id
    ? (await api.put(`/api/v1/vendors/${id}`, payload)).data
    : (await api.post("/api/v1/vendors", payload)).data) as { data: Vendor; message: string };
export const vendorActionApi = async (id: number, action: string, remarks?: string) =>
  (await api.post(`/api/v1/vendors/${id}/action`, { action, remarks })).data as { data: Vendor };

// ------------------------------------------------------------------
// Quotations
// ------------------------------------------------------------------
export interface QuotationItem {
  id?: number;
  requisition_item_id?: number | null;
  product_name?: string | null;
  sku?: string | null;
  vendor_product_name?: string | null;
  vendor_model?: string | null;
  brand?: string | null;
  hsn?: string | null;
  quantity: number | string;
  uom?: string | null;
  unit_rate: number | string;
  discount_type: "PERCENT" | "AMOUNT";
  discount_value: number | string;
  discount_amount?: number;
  taxable_amount?: number;
  gst_rate: number | string;
  gst_amount?: number;
  freight: number | string;
  packing: number | string;
  other_charges: number | string;
  total?: number;
  delivery_days?: number | string | null;
  warranty?: string | null;
  compliance: string;
  deviation?: string | null;
}

export interface Quotation {
  id: number;
  quotation_number: string;
  requisition_id: number;
  pr_number?: string | null;
  vendor_id: number;
  vendor_name: string;
  root_id: number;
  version: number;
  version_label: string;
  is_latest: boolean;
  vendor_reference?: string | null;
  quotation_date?: string | null;
  valid_until?: string | null;
  received_date?: string | null;
  received_by_name?: string | null;
  currency: string;
  payment_terms?: string | null;
  delivery_terms?: string | null;
  freight_terms?: string | null;
  delivery_days?: number | null;
  warranty_terms?: string | null;
  remarks?: string | null;
  attachments: StoredAttachment[];
  status: string;
  expired: boolean;
  subtotal: number;
  discount_total: number;
  taxable_total: number;
  gst_total: number;
  charges_total: number;
  grand_total: number;
  entered_by_name?: string | null;
  created_at?: string | null;
  item_count: number;
  items?: QuotationItem[];
  versions?: Quotation[];
  activity?: ActivityRow[];
}

export const getQuotationApi = async (id: number | string): Promise<Quotation> =>
  (await api.get(`/api/v1/vendor-quotations/${id}`)).data.data;
export const createQuotationApi = async (payload: Record<string, unknown>) =>
  (await api.post("/api/v1/vendor-quotations", payload)).data as { data: Quotation; message: string };
export const reviseQuotationApi = async (id: number, payload: Record<string, unknown>) =>
  (await api.post(`/api/v1/vendor-quotations/${id}/revise`, payload)).data as { data: Quotation; message: string };
export const setQuotationStatusApi = async (id: number, status: string, remarks?: string) =>
  (await api.post(`/api/v1/vendor-quotations/${id}/status`, { status, remarks })).data as { data: Quotation };

// ------------------------------------------------------------------
// Comparison
// ------------------------------------------------------------------
export interface ComparisonCell extends QuotationItem {
  charges: number;
  landed_unit_cost: number | null;
  short_quantity: boolean;
  lowest_rate: boolean;
  lowest_landed: boolean;
  fastest_delivery: boolean;
  deviation_flag: boolean;
  variance_percent: number | null;
}

export interface ComparisonColumn {
  quotation_id: number;
  quotation_number: string;
  vendor_id: number;
  vendor_name: string;
  vendor_reference?: string | null;
  version_label: string;
  status: string;
  expired: boolean;
  valid_until?: string | null;
  payment_terms?: string | null;
  delivery_terms?: string | null;
  warranty_terms?: string | null;
  delivery_days?: number | null;
  taxable_total: number;
  gst_total: number;
  charges_total: number;
  grand_total: number;
  performance?: Vendor["performance"];
  deviations: number;
  lowest_total: boolean;
  fastest_delivery: boolean;
  difference: number;
  variance_percent: number | null;
}

export interface Comparison {
  requisition_id: number;
  pr_number: string;
  columns: ComparisonColumn[];
  rows: {
    requisition_item_id: number;
    product_name: string;
    sku?: string | null;
    uom?: string | null;
    requested_quantity: number;
    approved_quantity?: number | null;
    quantity: number;
    quotes: Record<string, ComparisonCell>;
  }[];
  generated_at: string;
}

export const getComparisonApi = async (id: number | string, quotationIds?: number[]): Promise<Comparison> =>
  (
    await api.get(`/api/v1/procurement/requisitions/${id}/comparison`, {
      params: quotationIds?.length ? { quotation_ids: quotationIds.join(",") } : {},
    })
  ).data.data;
// ------------------------------------------------------------------
// Purchase orders
// ------------------------------------------------------------------
export interface PurchaseOrderItem {
  id: number;
  /** Null for a product added on the order, beyond the requisition. */
  requisition_item_id?: number | null;
  product_name?: string | null;
  sku?: string | null;
  hsn?: string | null;
  description?: string | null;
  uom?: string | null;
  quantity: number;
  received_quantity: number;
  unit_rate: number;
  discount_amount: number;
  taxable_amount: number;
  gst_rate: number;
  gst_amount: number;
  freight: number;
  other_charges: number;
  total: number;
}

/** Who asked for the goods and for what: a PO's "Requester Info". */
export interface RequestInfo {
  pr_number: string;
  employee_id?: string | null;
  requester_name?: string | null;
  requester_location?: string | null;
  department_name?: string | null;
  company_name?: string | null;
  purchase_type_label?: string | null;
  required_by?: string | null;
}

export interface PurchaseOrder {
  id: number;
  po_number: string;
  po_date: string;
  requisition_id: number;
  pr_number?: string | null;
  sales_order_id?: number | null;
  sales_order_number?: string | null;
  vendor_id: number;
  vendor_name: string;
  vendor_address?: string | null;
  vendor_gstin?: string | null;
  vendor_reference?: string | null;
  contact_name?: string | null;
  contact_designation?: string | null;
  contact_mobile?: string | null;
  contact_email?: string | null;
  /** The files sent with the order. */
  attachments?: StoredAttachment[];
  quotation_id: number;
  quotation_number?: string | null;
  quotation_version?: string | null;
  bill_to?: string | null;
  ship_to?: string | null;
  payment_terms?: string | null;
  payment_term_type?: string | null;
  advance_percent?: number | null;
  credit_days?: number | null;
  payment_mode?: string | null;
  delivery_terms?: string | null;
  freight_terms?: string | null;
  warranty_terms?: string | null;
  terms: string[];
  expected_delivery?: string | null;
  currency: string;
  subtotal: number;
  discount_total: number;
  taxable_total: number;
  gst_total: number;
  charges_total: number;
  /** Transport paid separately from the lines, when the order says so. */
  transport_charge?: number | null;
  grand_total: number;
  status: string;
  submitted_at?: string | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  sent_at?: string | null;
  acknowledged_at?: string | null;
  closed_at?: string | null;
  remarks?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  item_count: number;
  next_actions: string[];
  requester_name?: string | null;
  /** The list's own columns: the vendor's email and place, what the order is
      for, who in procurement has it and when the request began. */
  vendor_email?: string | null;
  vendor_location?: string | null;
  purpose?: string | null;
  assigned_name?: string | null;
  pr_date?: string | null;
  /** On the order's own page: the request behind it and the vendor. */
  requisition?: RequestInfo | null;
  vendor?: {
    name: string;
    contact_person?: string | null;
    designation?: string | null;
    mobile?: string | null;
    email?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pin_code?: string | null;
    gstin?: string | null;
    pan?: string | null;
  } | null;
  waiting_on?: ApprovalStepRow | null;
  can_decide?: boolean;
  /** Procurement: fill in and submit instalments. */
  can_submit_payments?: boolean;
  /** Accounts: approve, return and mark instalments paid. */
  can_approve_payments?: boolean;
  items?: PurchaseOrderItem[];
  approvals?: ApprovalStepRow[];
  payments?: PaymentInstalment[];
  activity?: ActivityRow[];
}

export interface PaymentInstalment {
  id: number;
  line_no: number;
  label: string;
  percent: number;
  amount: number;
  due_date?: string | null;
  week?: number | null;
  mode?: string | null;
  bank_name?: string | null;
  cheque_number?: string | null;
  cheque_date?: string | null;
  reference?: string | null;
  status: PaymentStatus;
  submitted_at?: string | null;
  submitted_by_name?: string | null;
  approved_at?: string | null;
  approved_by_name?: string | null;
  returned_reason?: string | null;
  returned_at?: string | null;
  returned_by_name?: string | null;
  paid_at?: string | null;
  paid_by_name?: string | null;
  /** What accounts recorded on marking it paid. */
  paid_reference?: string | null;
  paid_on?: string | null;
  proof?: StoredAttachment[];
  remarks?: string | null;
}

/** One instalment for its detail page: with its PO, the schedule and its history. */
export interface PaymentDetail extends PaymentInstalment {
  stage: string;
  overdue: boolean;
  purchase_order: {
    id: number;
    po_number: string;
    status: string;
    vendor_name?: string | null;
    vendor_gstin?: string | null;
    vendor_address?: string | null;
    grand_total: number;
    payment_terms?: string | null;
    pr_number?: string | null;
    created_by_name?: string | null;
    paid: number;
  };
  schedule: PaymentInstalment[];
  history: ActivityRow[];
  can_submit: boolean;
  can_approve: boolean;
}

/** What accounts record when marking an instalment paid; all optional. */
export interface PaidDetails {
  paid_reference?: string;
  paid_on?: string;
  proof?: StoredAttachment[];
}

export const getPaymentDetailApi = async (poId: number | string, paymentId: number | string): Promise<PaymentDetail> =>
  (await api.get(`/api/v1/purchase-orders/${poId}/payments/${paymentId}`)).data.data;

/** PENDING (procurement to submit) -> SUBMITTED (with accounts) ->
    APPROVED -> PAID; accounts may send a submission back (RETURNED). */
export type PaymentStatus = "PENDING" | "RETURNED" | "SUBMITTED" | "APPROVED" | "PAID";
export type PaymentAction = "SUBMIT" | "APPROVE" | "REJECT" | "MARK_PAID";

/** Procurement submits; accounts approve, return (remarks needed) or mark paid. */
export const paymentActionApi = async (
  poId: number,
  paymentId: number,
  action: PaymentAction,
  remarks?: string,
  paid?: PaidDetails,
) =>
  (await api.post(`/api/v1/purchase-orders/${poId}/payments/${paymentId}/action`, { action, remarks, ...paid })).data as {
    data: PurchaseOrder;
    message: string;
  };

/** The Purchase Orders KPI row, across every PO (not the page on screen). */
export interface PurchaseOrderSummary {
  committed: { count: number; value: number };
  drafts: { count: number; value: number };
  /** Every order that is not cancelled, with how many began this month and last. */
  total: { count: number; value: number; this_month: number; last_month: number };
  pending_approval: { count: number; value: number };
  to_receive: { count: number; value: number };
  received: { count: number; value: number };
  paid: { value: number; outstanding: number };
  overdue_payments: { count: number; value: number };
}

export const getPurchaseOrdersApi = async (params: Record<string, unknown>) =>
  (await api.get("/api/v1/purchase-orders", { params })).data as {
    data: PurchaseOrder[];
    total: number;
    counts: Record<string, number>;
    /** The tabs: all, draft, pending, confirmed, completed, cancelled. */
    stages: Record<string, number>;
    summary: PurchaseOrderSummary;
  };
/** New Purchase Order: the caller's companies, each with its Bill To and warehouses. */
export interface PurchaseOrderFormMeta {
  companies: {
    id: string;
    name: string;
    bill_to: string;
    warehouses: { id: string; name: string; address: string }[];
  }[];
  terms: string[];
  gst_rates: number[];
  /** The number a new order would take, unless someone saves one first. */
  next_number?: string;
}
export const getPurchaseOrderFormMetaApi = async (): Promise<PurchaseOrderFormMeta> =>
  (await api.get("/api/v1/purchase-orders/form-meta")).data.data;
export interface CatalogueItem {
  sku: string;
  name: string | null;
  unit: string | null;
  hsn: string | null;
}
/** A company's products, to add one to an order beyond its requisition. */
export const getPurchaseOrderCatalogueApi = async (companyId: string, search?: string): Promise<CatalogueItem[]> =>
  (await api.get("/api/v1/purchase-orders/catalogue", { params: { company_id: companyId, search: search || undefined } })).data.data;
export const updateVendorBankApi = async (id: number, payload: Record<string, string>): Promise<{ data: Vendor; message: string }> =>
  (await api.patch(`/api/v1/vendors/${id}/bank`, payload)).data;
/** An approved desk requisition with lines still to order. */
export interface RequisitionOption {
  id: number;
  pr_number: string;
  /** The purchase requisition's number, when one was raised. */
  purchase_number?: string | null;
  purpose: string | null;
  company_name: string | null;
  requester_name: string | null;
  required_by: string | null;
  open_lines: number;
}
/** A vendor's latest quotation line on a requisition line. */
export interface QuotedLine {
  quantity: number;
  unit_rate: number;
  gst_rate: number;
  discount_amount: number;
  total: number;
}
/** What New Purchase Order fills in from a chosen requisition. */
export interface RequisitionPrefill {
  id: number;
  pr_number: string;
  company_id: string | null;
  department_id: number | null;
  purchase_type: string;
  required_by: string | null;
  delivery_location: string | null;
  delivery_address?: string | null;
  /** The same address field by field, when it can be read that way. */
  delivery_fields?: AddressParts | null;
  purchase_type_other?: string | null;
  purpose: string | null;
  preferred_vendor_id: number | null;
  request?: RequestInfo;
  items: {
    id: number;
    product_name: string;
    sku: string | null;
    hsn: string | null;
    uom: string;
    quantity: number;
    est_unit_price: number | null;
    tax_percent: number | null;
    specification?: string | null;
    category?: string | null;
  }[];
  quotations: {
    id: number;
    quotation_number: string;
    version_label: string | null;
    vendor_id: number;
    vendor_name: string;
    valid_until: string | null;
    expired: boolean;
    lines: Record<string, QuotedLine>;
  }[];
}
export const getPurchaseOrderRequisitionsApi = async (): Promise<RequisitionOption[]> =>
  (await api.get("/api/v1/purchase-orders/requisitions")).data.data;
export const getPurchaseOrderRequisitionPrefillApi = async (id: number | string): Promise<RequisitionPrefill> =>
  (await api.get(`/api/v1/purchase-orders/requisitions/${id}`)).data.data;
/** A draft PO from the New Purchase Order form; the server prices it and builds the schedule. */
export const createDirectPurchaseOrderApi = async (payload: Record<string, unknown>) =>
  (await api.post("/api/v1/purchase-orders/direct", payload)).data as { data: PurchaseOrder; message: string };
/** A draft and its requisition, to open it on the order form again. */
export const getPurchaseOrderEditFormApi = async (id: number | string): Promise<{ order: PurchaseOrder; prefill: RequisitionPrefill }> =>
  (await api.get(`/api/v1/purchase-orders/${id}/form`, { skipErrorToast: true })).data.data;
/** A draft saved again from the order form, by the rules of a new one. */
export const updateDirectPurchaseOrderApi = async (id: number, payload: Record<string, unknown>) =>
  (await api.put(`/api/v1/purchase-orders/${id}/direct`, payload)).data as { data: PurchaseOrder; message: string };
export const getPurchaseOrderApi = async (id: number | string): Promise<PurchaseOrder> =>
  (await api.get(`/api/v1/purchase-orders/${id}`)).data.data;
/** A draft PO from a vendor's quotation, for the chosen lines, with its payment terms. */
export const createPurchaseOrderApi = async (payload: Record<string, unknown>) =>
  (await api.post("/api/v1/purchase-orders", payload)).data as { data: PurchaseOrder; message: string };
/** Per line of an approved requisition: what is open and what is in stock, store by store. */
export interface RequisitionStockLine {
  requisition_item_id: number;
  product_name: string;
  sku?: string | null;
  has_serials: boolean;
  needed: number;
  ordered: number;
  issued: number;
  open: number;
  available: number;
  stores: { warehouse_id: string; warehouse_name: string; available: number }[];
}
export const getRequisitionStockApi = async (requisitionId: number | string): Promise<RequisitionStockLine[]> =>
  (await api.get(`/api/v1/procurement/requisitions/${requisitionId}/stock`)).data.data;
/** One draft PO per vendor, from the vendor chosen for each line; all or none. */
export const createVendorPurchaseOrdersApi = async (requisitionId: number, orders: Record<string, unknown>[]) =>
  (await api.post(`/api/v1/procurement/requisitions/${requisitionId}/purchase-orders`, { orders })).data as {
    data: PurchaseOrder[];
    message: string;
  };
export const decidePurchaseOrderApi = async (id: number, decision: "APPROVE" | "REJECT", remarks?: string) =>
  (await api.post(`/api/v1/purchase-orders/${id}/decision`, { decision, remarks })).data as {
    data: PurchaseOrder;
    message: string;
  };
/** One instalment on the Payment Calendar, with the PO it belongs to. */
export interface CalendarPayment {
  id: number;
  purchase_order_id: number;
  po_number: string;
  vendor_name?: string | null;
  link: string;
  label: string;
  percent: number;
  amount: number;
  due_date?: string | null;
  week?: number | null;
  week_start?: string | null;
  mode?: string | null;
  bank_name?: string | null;
  cheque_number?: string | null;
  cheque_date?: string | null;
  reference?: string | null;
  status: PaymentStatus;
  /** "Awaiting accounts approval" and the like. */
  stage: string;
  overdue: boolean;
  submitted_by_name?: string | null;
  approved_by_name?: string | null;
  returned_reason?: string | null;
  returned_by_name?: string | null;
  paid_by_name?: string | null;
  paid_reference?: string | null;
  paid_on?: string | null;
  proof?: StoredAttachment[];
  remarks?: string | null;
}

export interface PaymentCalendar {
  weeks: {
    week_start: string | null;
    week: number | null;
    rows: CalendarPayment[];
    total: number;
    pending: number;
  }[];
  summary: {
    pending: number;
    overdue: number;
    with_procurement: number;
    with_accounts: number;
    approved: number;
    paid: number;
    count: number;
  };
  can_submit: boolean;
  can_approve: boolean;
}

/** Every approved PO's instalments by week. Unpaid ones from before
    ``start`` are always included, marked overdue. */
export const getPaymentCalendarApi = async (params: {
  start?: string;
  end?: string;
  status?: string;
}): Promise<PaymentCalendar> =>
  (await api.get("/api/v1/purchase-orders/payment-calendar", { params })).data.data;

export const updatePaymentApi = async (poId: number, paymentId: number, payload: Record<string, unknown>) =>
  (await api.put(`/api/v1/purchase-orders/${poId}/payments/${paymentId}`, payload)).data as {
    data: PurchaseOrder;
    message: string;
  };
export const purchaseOrderActionApi = async (id: number, action: string, remarks?: string) =>
  (await api.post(`/api/v1/purchase-orders/${id}/action`, { action, remarks })).data as {
    data: PurchaseOrder;
    message: string;
  };
/** A PO has a PDF only once approved; the server refuses it before that. */
const PDF_READY = ["APPROVED", "SENT", "ACKNOWLEDGED", "PARTIALLY_RECEIVED", "FULLY_RECEIVED", "CLOSED"];
/** Why this PO's PDF cannot be downloaded yet, or undefined when it can. */
export const poPdfUnavailable = (status: string) =>
  PDF_READY.includes(status)
    ? undefined
    : status === "CANCELLED"
      ? "This PO is cancelled, so it has no PDF."
      : "The PO's PDF can be downloaded once the PO is approved.";
export const downloadPurchaseOrderPdfApi = async (id: number, number: string) => {
  const response = await api.get(`/api/v1/purchase-orders/${id}/pdf`, { responseType: "blob", timeout: 60000 });
  const url = URL.createObjectURL(response.data as Blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Purchase_Order_${number}.pdf`;
  link.click();
  URL.revokeObjectURL(url);
};

/** The detail an API error carries, or a fallback. */
export const errorDetail = (error: unknown, fallback: string): string =>
  (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;
