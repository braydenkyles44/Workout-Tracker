import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizedPreferences(value: unknown) {
  const input = value && typeof value === "object"
    ? value as Record<string, unknown>
    : {};
  const time = (candidate: unknown, fallback: string) =>
    typeof candidate === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(candidate)
      ? candidate
      : fallback;

  return {
    enabled: input.enabled === true,
    streak: input.streak !== false,
    meal: input.meal !== false,
    water: input.water !== false,
    waterStart: time(input.waterStart, "09:00"),
    waterEnd: time(input.waterEnd, "19:00"),
    waterInterval: [1, 2, 3].includes(Number(input.waterInterval))
      ? Number(input.waterInterval)
      : 2,
  };
}

function isSupportedPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (
      host === "fcm.googleapis.com" ||
      host === "web.push.apple.com" ||
      host === "push.services.mozilla.com" ||
      host.endsWith(".push.services.mozilla.com") ||
      host.endsWith(".notify.windows.com")
    );
  } catch {
    return false;
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Push service is not configured." }, 500);
  }

  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  if (request.method === "GET") {
    if (!publicKey) {
      return jsonResponse({ error: "Push service is not configured." }, 503);
    }
    return jsonResponse({ publicKey });
  }
  if (request.method !== "POST" && request.method !== "DELETE") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const accessToken = request.headers.get("Authorization")?.replace(
    /^Bearer\s+/i,
    "",
  );
  if (!accessToken) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const supabase = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(
    accessToken,
  );
  if (authError || !authData.user) {
    return jsonResponse({ error: "Authentication failed." }, 401);
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid request body." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON request body." }, 400);
  }

  if (request.method === "DELETE") {
    const endpoint = body.endpoint;
    if (!isSupportedPushEndpoint(endpoint)) {
      return jsonResponse({ error: "A valid push endpoint is required." }, 400);
    }
    const { error } = await supabase
      .from("pulselog_push_subscriptions")
      .delete()
      .eq("user_id", authData.user.id)
      .eq("endpoint", endpoint);
    if (error) {
      return jsonResponse(
        { error: "Could not remove this push subscription." },
        500,
      );
    }
    return jsonResponse({ ok: true });
  }

  const subscription = body.subscription;
  if (
    !subscription || typeof subscription !== "object" ||
    Array.isArray(subscription)
  ) {
    return jsonResponse({ error: "A push subscription is required." }, 400);
  }
  const pushSubscription = subscription as Record<string, unknown>;
  const keys = pushSubscription.keys as Record<string, unknown> | undefined;
  if (
    !isSupportedPushEndpoint(pushSubscription.endpoint) ||
    typeof keys?.p256dh !== "string" ||
    typeof keys?.auth !== "string"
  ) {
    return jsonResponse({ error: "The push subscription is invalid." }, 400);
  }

  const preferences = normalizedPreferences(body.preferences);
  if (!preferences.enabled || preferences.waterStart >= preferences.waterEnd) {
    return jsonResponse({
      error: "Enable reminders and choose a valid water time range.",
    }, 400);
  }
  const timezone = typeof body.timezone === "string" ? body.timezone : "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    return jsonResponse({ error: "The device time zone is invalid." }, 400);
  }

  const { data: previous, error: readError } = await supabase
    .from("pulselog_push_subscriptions")
    .select("user_id,last_sent")
    .eq("endpoint", pushSubscription.endpoint)
    .maybeSingle();
  if (readError) {
    return jsonResponse({ error: "Could not read push subscription." }, 500);
  }

  const { error: writeError } = await supabase
    .from("pulselog_push_subscriptions")
    .upsert({
      endpoint: pushSubscription.endpoint,
      user_id: authData.user.id,
      subscription: pushSubscription,
      preferences,
      timezone,
      last_sent: previous?.user_id === authData.user.id
        ? previous.last_sent
        : {},
      updated_at: new Date().toISOString(),
    }, { onConflict: "endpoint" });
  if (writeError) {
    return jsonResponse({ error: "Could not save push subscription." }, 500);
  }

  return jsonResponse({ ok: true });
});
