/** The procurement desk's list is the Purchase Requisition list now; old
 *  links and bookmarks land there. */

import { redirect } from "next/navigation";

export default function ProcurementDeskPage() {
  redirect("/procurement/purchase-requisitions");
}
