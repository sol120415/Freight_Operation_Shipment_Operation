import { createClient } from "@/lib/supabase/server";
import type { CourierPartner, FleetAssignment, Shipment, ShipmentDispatch } from "@/types";

export interface WalkInQueueRow extends Shipment {
  assignment?: FleetAssignment | null;
  dispatch?: ShipmentDispatch | null;
}

export async function listWalkInQueue(department: "Fleet Operations" | "Customer Service"): Promise<WalkInQueueRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("shipments")
    .select("*")
    .eq("processing_department", department)
    .not("workflow_state", "in", "(DELIVERED,CANCELLED,RETURNED)")
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as Shipment[];
  if (rows.length === 0) return rows;
  const shipmentIds = rows.map((row) => row.id);
  const [{ data: assignments }, { data: dispatches }] = await Promise.all([
    department === "Fleet Operations"
      ? supabase.from("fleet_assignments").select("*").in("shipment_id", shipmentIds)
      : Promise.resolve({ data: [] }),
    supabase.from("shipment_dispatches").select("*").eq("dispatch_target", department === "Fleet Operations" ? "FLEET" : "EXTERNAL_SUBSYSTEM").in("shipment_id", shipmentIds),
  ]);
  const byShipment = new Map(((assignments ?? []) as FleetAssignment[]).map((assignment) => [assignment.shipment_id, assignment]));
  const dispatchByShipment = new Map(((dispatches ?? []) as ShipmentDispatch[]).map((dispatch) => [dispatch.shipment_id, dispatch]));
  return rows.map((row) => ({ ...row, assignment: byShipment.get(row.id) ?? null, dispatch: dispatchByShipment.get(row.id) ?? null }));
}

export async function listFleetPersonnel() {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name, email, role").eq("is_active", true).in("role", ["FleetPersonnel", "Courier"]);
  return data ?? [];
}

export async function listCourierPartners(): Promise<CourierPartner[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("courier_partners").select("*").eq("is_active", true).order("name");
  return (data ?? []) as CourierPartner[];
}
