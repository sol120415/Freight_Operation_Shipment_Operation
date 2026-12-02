import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";

export default async function LegacyPickupPage() {
  await requirePermission("bookings.manage");
  redirect("/booking");
}
