/** The Payment Calendar is a view of Purchase Orders now; old links and
 *  bookmarks land there. */

import { redirect } from "next/navigation";

export default function PaymentCalendarPage() {
  redirect("/procurement/purchase-orders?view=calendar");
}
