/** "New Procurement" is Add Purchase Requisition now. */

import { redirect } from "next/navigation";

export default function NewProcurementPage() {
  redirect("/procurement/purchase-requisitions/new");
}
