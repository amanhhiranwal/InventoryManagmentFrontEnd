"use client";

/** New Purchase Order: vendor, products, payment schedule, addresses and
 *  terms, filled in like a sales order. The server refuses anyone without
 *  purchase_order.manage and procurement.manage. */

import PurchaseOrderForm from "@/features/procurement/components/PurchaseOrderForm";

export default function NewPurchaseOrderPage() {
  return <PurchaseOrderForm />;
}
