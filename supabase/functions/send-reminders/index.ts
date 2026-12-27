import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import webpush from "npm:web-push@4.0.0";
import {
  type AccountData,
  dueReminders,
  localDateAndTime,
  type ReminderPreferences,
} from "../_shared/reminders.ts";

type PushRow = {
  endpoint: string;
  user_id: string;
  subscription: {
    endpoint: string;
    expirationTime: number | null;
    keys: { p256dh: string; auth: string };
  };
  preferences: ReminderPreferences;
  timezone: string;
  last_sent: { date?: string; reminders?: Record<string, string> } | null;
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  const expectedSecret = Deno.env.get("PUSH_SCHEDULER_SECRET");
  if (!expectedSecret) {
    return jsonResponse({ error: "Scheduler is not configured." }, 500);
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  if (request.headers.get("Authorization") !== `Bearer ${expectedSecret}`) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT");
  if (!projectUrl || !serviceRoleKey || !publicKey || !privateKey || !subject) {
    return jsonResponse({ error: "Push service is not configured." }, 500);
  }

  const supabase = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const [
    { data: subscriptions, error: subscriptionsError },
    { data: accounts, error: accountsError },
  ] = await Promise.all([
    supabase
      .from("pulselog_push_subscriptions")
      .select("endpoint,user_id,subscription,preferences,timezone,last_sent"),
    supabase.from("pulselog_user_data").select("user_id,data"),
  ]);
  if (subscriptionsError || accountsError) {
    console.error(
      "Could not load push reminder data:",
      subscriptionsError || accountsError,
    );
    return jsonResponse({ error: "Could not load reminder data." }, 500);
  }

  const accountData = new Map<string, AccountData>(
    (accounts || []).map((row) => [row.user_id, row.data || {}]),
  );
  const now = new Date();
  let sentCount = 0;
  let removedCount = 0;

  for (const row of (subscriptions || []) as PushRow[]) {
    const snapshot = accountData.get(row.user_id);
    if (!snapshot?.state) continue;
    let local;
    try {
      local = localDateAndTime(row.timezone || "UTC", now);
    } catch {
      local = localDateAndTime("UTC", now);
    }
    const prior = row.last_sent?.date === local.date
      ? row.last_sent.reminders || {}
      : {};
    const due = dueReminders(
      row.preferences,
      snapshot,
      local.date,
      local.minutes,
      prior,
    );
    if (!due.length) continue;

    const sent = { ...prior };
    for (const reminder of due) {
      try {
        await webpush.sendNotification(
          row.subscription,
          JSON.stringify({
            title: reminder.title,
            body: reminder.body,
            tag: `pulselog-${reminder.id}`,
            url: "./workout_tracker.html",
          }),
          { TTL: 300 },
        );
        sent[reminder.id] = reminder.time;
        sentCount++;
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          const { error: deleteError } = await supabase
            .from("pulselog_push_subscriptions")
            .delete()
            .eq("endpoint", row.endpoint);
          if (!deleteError) removedCount++;
        } else {
          console.error(`Could not send reminder to ${row.endpoint}:`, error);
        }
      }
    }

    if (Object.keys(sent).length) {
      const { error } = await supabase
        .from("pulselog_push_subscriptions")
        .update({
          last_sent: { date: local.date, reminders: sent },
          updated_at: new Date().toISOString(),
        })
        .eq("endpoint", row.endpoint);
      if (error) console.error("Could not record sent reminders:", error);
    }
  }

  return jsonResponse({ sent: sentCount, removed: removedCount });
});
