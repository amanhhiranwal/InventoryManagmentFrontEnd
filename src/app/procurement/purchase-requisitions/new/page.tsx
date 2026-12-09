"use client";

/** Add Purchase Requisition: procurement's own purchase, with no
 *  pre-requisition. The server refuses anyone without procurement.manage. */

import PurchaseRequisitionForm from "@/features/procurement/components/PurchaseRequisitionForm";

export default function NewPurchaseRequisitionPage() {
  return <PurchaseRequisitionForm />;
}
