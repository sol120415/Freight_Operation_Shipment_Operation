import { createAdminClient } from "@/lib/supabase/admin";
import { withErrors, rateLimit, clientIp, jsonOk, ApiError, validate } from "@/lib/server/api";
import { externalTrackingUpdateSchema } from "@/lib/validation/schemas";

/**
 * Inbound tracking webhook for Fleet and the future external delivery
 * subsystem. It uses a separate secret because the sender is not an in-app
 * user and should not receive a normal employee login.
 */
export async function POST(request: Request) {
  return withErrors(async () => {
    const secret = process.env.TRACKING_WEBHOOK_SECRET;
    if (!secret) throw new ApiError(503, "TRACKING_WEBHOOK_SECRET is not configured");
    const authorization = request.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : null;
    if (!token || token !== secret) throw new ApiError(401, "Invalid tracking webhook token");
    if (!rateLimit(`tracking:${clientIp(request)}`, 120)) {
      throw new ApiError(429, "Rate limit exceeded; try again shortly");
    }

    const body = await request.json().catch(() => {
      throw new ApiError(400, "Invalid JSON body");
    });
    const input = validate(externalTrackingUpdateSchema, body);
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("receive_external_tracking_update", {
      p_source_system: input.sourceSystem,
      p_external_tracking_number: input.externalTrackingNumber,
      p_status: input.status,
      p_external_event_id: input.externalEventId || null,
      p_message: input.message || null,
      p_location: input.location || null,
      p_occurred_at: input.occurredAt ?? new Date().toISOString(),
      p_raw_payload: input.rawPayload,
    });
    if (error) throw new ApiError(502, error.message, "tracking_ingest_failed");
    return jsonOk(data);
  }, "integrations/tracking");
}
