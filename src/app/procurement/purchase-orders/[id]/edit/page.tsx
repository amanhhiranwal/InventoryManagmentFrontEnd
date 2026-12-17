"use client";

/** A draft Purchase Order, opened on the order form with what it holds. The
 *  server refuses anyone without purchase_order.manage and
 *  procurement.manage, and any order that is no longer a draft. */

import { useParams } from "next/navigation";

import PurchaseOrderForm from "@/features/procurement/components/PurchaseOrderForm";

export default function EditPurchaseOrderPage() {
  const { id } = useParams<{ id: string }>();
  return <PurchaseOrderForm orderId={id} />;
}
