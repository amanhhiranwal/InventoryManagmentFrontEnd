import api from "@/lib/axios";
import { downloadFile } from "@/lib/downloadFile";

/** An address as the proforma invoice stores it. */
export interface InvoiceAddress {
  street?: string;
  city?: string;
  state?: string;
  pin?: string;
  zipCode?: string;
  country?: string;
}

export interface TaxInvoiceItem {
  product?: string;
  model?: string | null;
  hsn?: string | null;
  qty?: number;
  rate?: number;
  serials?: string[];
}

/** What accounts fill in; prefilled from the latest proforma invoice. */
export interface TaxInvoiceFields {
  mode_of_payment: string;
  reference: string;
  buyer_order_no: string;
  buyer_order_date?: string | null;
  other_references: string;
  dispatched_through: string;
  destination: string;
  terms_of_delivery: string;
  vehicle_number: string;
}

export interface TaxInvoiceDraft extends TaxInvoiceFields {
  order_id: number;
  order_number: string;
  pi_number?: string | null;
  bill_to: InvoiceAddress;
  ship_to: InvoiceAddress;
  party?: string | null;
  items: TaxInvoiceItem[];
  grand_total: number;
  needs_eway_bill: boolean;
  /** The PI's terms & conditions. */
  terms?: string[];
}

export interface TaxInvoice extends TaxInvoiceFields {
  id: number;
  sales_order_id: number;
  invoice_number: string;
  invoice_date?: string | null;
  grand_total: number;
  bill_to: InvoiceAddress;
  ship_to: InvoiceAddress;
  party?: string | null;
  items: TaxInvoiceItem[];
  /** The PI's terms & conditions, printed on the invoice too. */
  terms?: string[];
  needs_eway_bill: boolean;
  eway_status: "NONE" | "GENERATED" | "MANUAL" | "FAILED";
  eway_bill_no?: string | null;
  eway_bill_date?: string | null;
  eway_valid_upto?: string | null;
  eway_details: Record<string, string | number | null>;
  eway_error?: string | null;
  created_by_name?: string | null;
}

export interface TaxInvoiceForm {
  invoice: TaxInvoice | null;
  draft?: TaxInvoiceDraft;
  can_edit_ship_to: boolean;
  /** The Roles & Access tick for raising tax invoices and e-way bills. */
  can_raise?: boolean;
  eway_threshold?: number;
  /** Null when the system cannot tell; accounts choose from `companies`. */
  company_id?: string | null;
  companies?: { id: string; name: string }[];
}

export interface EwaySettings {
  provider: string;
  can_generate: boolean;
  transport_modes: Record<string, string>;
}

/** Transport details for the e-way bill. */
export interface EwayTransport {
  transport_mode: string;
  distance_km: string;
  vehicle_number: string;
  transporter_id: string;
  transporter_name: string;
  transport_doc_no: string;
  transport_doc_date: string;
}

export const getTaxInvoiceFormApi = async (orderId: number): Promise<TaxInvoiceForm> =>
  (await api.get(`/api/v1/tax-invoices/orders/${orderId}/form`)).data.data;

export const generateTaxInvoiceApi = async (orderId: number, payload: Record<string, unknown>) =>
  (await api.post(`/api/v1/tax-invoices/orders/${orderId}`, payload)).data as { data: TaxInvoice; message: string };

export const getEwaySettingsApi = async (): Promise<EwaySettings> =>
  (await api.get("/api/v1/tax-invoices/eway-settings")).data.data;

export const generateEwayBillApi = async (invoiceId: number, transport: EwayTransport) =>
  (await api.post(`/api/v1/tax-invoices/${invoiceId}/eway-bill`, transport)).data as { data: TaxInvoice; message: string };

export const recordEwayBillApi = async (invoiceId: number, payload: Record<string, unknown>) =>
  (await api.put(`/api/v1/tax-invoices/${invoiceId}/eway-bill`, payload)).data as { data: TaxInvoice; message: string };

const safe = (number: string) => number.replace(/[^A-Za-z0-9-]+/g, "-");

export const downloadTaxInvoicePdfApi = (invoice: { id: number; invoice_number: string }) =>
  downloadFile(`/api/v1/tax-invoices/${invoice.id}/pdf`, `Tax_Invoice_${safe(invoice.invoice_number)}.pdf`);

export const downloadEwayBillPdfApi = (invoice: { id: number; eway_bill_no?: string | null }) =>
  downloadFile(`/api/v1/tax-invoices/${invoice.id}/eway-bill/pdf`, `EWay_Bill_${invoice.eway_bill_no || invoice.id}.pdf`);

/** The PDF as a blob URL, for the preview; the caller revokes it. */
export const pdfUrlApi = async (path: string): Promise<string> => {
  const { data } = await api.get(path, { responseType: "blob" });
  return URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
};
