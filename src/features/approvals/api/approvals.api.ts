import api from "@/lib/axios";

/* =========================================================
   DISCOUNT APPROVALS

   A discount is applied by a salesperson and signed for above them. The
   bands - who carries how much - are set by a super admin on the Quotation
   Approval screen. Dealer price ignores them: it is a transfer price and
   the CEO sets it.
========================================================= */

export const PRICE_TYPE = {
  /** End Customer Price - what a discount comes off. */
  ECP: "ECP",
  /** Dealer Price, the transfer price. Non-negotiable. */
  DP: "DP",
} as const;

export type PriceType = (typeof PRICE_TYPE)[keyof typeof PRICE_TYPE];

export const PRICE_TYPE_LABEL: Record<PriceType, string> = {
  ECP: "End Customer Price",
  DP: "Dealer Price",
};

export type ApprovalDocumentType = "QUOTATION" | "SALES_ORDER";

export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";

export interface ApprovalStep {
  role: string;
  approver_id?: string | null;
  approver_name?: string | null;
  decision?: "APPROVED" | "REJECTED" | null;
  remarks?: string | null;
  decided_at?: string | null;
}

export interface SalesApproval {
  id: number;
  document_type: ApprovalDocumentType;
  document_id: number;
  document_number?: string | null;

  price_type: PriceType;
  discount_percent: number;
  discount_amount?: number | null;
  orc_percent?: number | null;
  orc_amount?: number | null;
  document_value?: number | null;

  status: ApprovalStatus;
  current_step: number;
  /** The role holding it up, or null once it is decided. */
  waiting_on?: string | null;
  steps: ApprovalStep[];

  requested_by?: string | null;
  requested_by_name?: string | null;
  requested_at?: string | null;
  decided_at?: string | null;
  remarks?: string | null;
  /** One line explaining why these approvals are needed. */
  reason?: string | null;
}

/** The two lists of approvers a sales order is signed by, in order. */
export type ApprovalRuleKey = "with_advance" | "without_advance";

export interface ApprovalRule {
  key: ApprovalRuleKey;
  title: string;
  /** When this list applies, in words. */
  when: string;
  /** Role names, in the order they sign. */
  steps: string[];
}

export interface ApprovalRules {
  rules: ApprovalRule[];
  /** The roles an approver can be picked from. */
  options: string[];
  max_approvers: number;
  /** Set when the saved lists could not be read and the standard ones are
      in force: said on the screen, not shown as if they had been saved. */
  warning?: string | null;
}

/**
 * Who signs a sales order, by the advance payment in its payment terms.
 * Needs the sales_approval.manage permission (a super admin has it); the
 * server refuses anyone else.
 */
export const getApprovalRulesApi = async (): Promise<ApprovalRules> => {
  const { data } = await api.get("/api/v1/approvals/rules");
  return data.data;
};

/** Replace both lists. The server checks every approver again. */
export const saveApprovalRulesApi = async (
  lists: Record<ApprovalRuleKey, string[]>,
): Promise<ApprovalRules> => {
  const { data } = await api.put("/api/v1/approvals/rules", lists);
  return data.data;
};

/** Who would have to approve this, without raising anything. */
/** What the preview endpoint answers with. */
export interface ApprovalPreview {
  /** The roles that must sign, senior-most last. Empty means nobody. */
  chain: string[];
  /** ECP or DP, as the server derived it from the customer type. */
  price_type: PriceType;
  /** One line explaining why these approvals are needed. */
  reason: string;
  needs_approval: boolean;
  ceilings: Record<string, number | null>;
}

/**
 * Who would have to approve this, without raising anything.
 *
 * ``customerType`` is what the form actually knows; the price list follows
 * from it on the server, so the screen and the refusal cannot describe
 * different deals. ``documentType`` matters because a proposal always ends
 * at the CEO and a sales order raised off a signed one does not.
 */
export const previewApprovalApi = async (
  priceType: PriceType,
  discountPercent: number,
  context?: { customerType?: string; documentType?: string },
): Promise<ApprovalPreview> => {
  const { data } = await api.get("/api/v1/approvals/preview", {
    params: {
      price_type: priceType,
      discount_percent: discountPercent,
      customer_type: context?.customerType || undefined,
      document_type: context?.documentType || undefined,
    },
  });
  return data.data;
};

export interface RequestApprovalPayload {
  document_type: ApprovalDocumentType;
  document_id: number;
  document_number?: string | null;
  price_type: PriceType;
  discount_percent: number;
  discount_amount?: number | null;
  orc_percent?: number | null;
  orc_amount?: number | null;
  document_value?: number | null;
  remarks?: string | null;
}

export const requestApprovalApi = async (
  payload: RequestApprovalPayload,
): Promise<SalesApproval | null> => {
  const { data } = await api.post("/api/v1/approvals", payload);
  return data.data ?? null;
};

/** Requests this user is the one holding up. */
export const getPendingApprovalsApi = async (): Promise<SalesApproval[]> => {
  const { data } = await api.get("/api/v1/approvals/pending");
  return Array.isArray(data?.data) ? data.data : [];
};

/** Every request raised by someone this user can see. */
export const getApprovalsApi = async (): Promise<SalesApproval[]> => {
  const { data } = await api.get("/api/v1/approvals");
  return Array.isArray(data?.data) ? data.data : [];
};

export const getApprovalForDocumentApi = async (
  documentType: ApprovalDocumentType,
  documentId: number | string,
): Promise<SalesApproval | null> => {
  const { data } = await api.get(
    `/api/v1/approvals/document/${documentType}/${documentId}`,
  );
  return data.data ?? null;
};

/** Every approval ever raised on this document, newest first.
 *
 *  A document rejected and resubmitted has more than one. The first row
 *  is the open request; the rest are what happened before it, which is
 *  where a rejection and its reason live once it has been resubmitted. */
export const decideApprovalApi = async (
  approvalId: number,
  approve: boolean,
  remarks?: string,
): Promise<SalesApproval> => {
  const { data } = await api.put(`/api/v1/approvals/${approvalId}/decide`, {
    approve,
    remarks,
  });
  return data.data;
};

export const withdrawApprovalApi = async (
  approvalId: number,
): Promise<SalesApproval> => {
  const { data } = await api.put(`/api/v1/approvals/${approvalId}/withdraw`);
  return data.data;
};

/** Where a document lives, for the link off an approval row. */
export function approvalDocumentLink(approval: SalesApproval): string {
  return approval.document_type === "QUOTATION"
    ? `/sales/quotations/${approval.document_id}`
    : `/sales/orders/${approval.document_id}`;
}

export function approvalDocumentLabel(type: ApprovalDocumentType): string {
  return type === "QUOTATION" ? "Proposal" : "Sales Order";
}
