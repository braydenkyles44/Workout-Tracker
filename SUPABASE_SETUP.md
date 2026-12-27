# Supabase account setup

PulseLog uses Supabase Auth for email/phone and password sign-in, and a
row-level-secured table for each account's workouts and profile. The app uses
Supabase's HTTPS APIs directly; no service-role key or server secret belongs in
the browser.

1. Create a Supabase project.
2. In the SQL Editor, run `supabase-setup.sql`. If the account table is already
   installed, rerun the updated file to create the push-subscription table.
3. In **Authentication → URL Configuration**, add the deployed PulseLog URL to
   the allowed redirect URLs. Email confirmation links return to the app page
   without temporary query or hash parameters. A device may open that page in
   the browser instead of the installed home-screen app; the web app cannot
   force the operating system to launch the installed app from an email link.
   If that happens, reopen PulseLog from the home-screen icon and log in with
   the confirmed account.
4. Enable email/password sign-in. To allow phone/password sign-in, enable phone
   auth and configure an SMS provider in Supabase. Phone sign-ups use an SMS
   verification code. Phone numbers must include their country code (for
   example, `+15551234567`).
5. The Project URL and **publishable key** are configured in `supabase-config.js`.
   These public keys are intended for browser use; never put a service-role key
   in this file.

The supplied Project URL and publishable key are already in the app config.
Run the SQL migration and enable the desired Auth providers before testing
accounts; without the table, cloud sync will report an error. Keep Row Level
Security enabled on `pulselog_user_data`; its policies restrict every row to
the authenticated owner.

New sign-ups carry over workout data already saved in that browser. If email
confirmation is enabled, that initial data is uploaded after the user confirms
and signs in. Signing in on another device loads the account's cloud data;
local browser data is not silently merged into an existing account.

Only a user's name is kept in Supabase Auth metadata. Birthday, height, weight,
workout history, nutrition, plans, goals, and profile records are stored in
their owner-restricted `pulselog_user_data` row.

## Background reminders

Background push requires an authenticated PulseLog account and a deployed
Supabase Edge Function scheduler. The normal in-app reminder timer still works
without this setup, but can only notify while PulseLog is open.

1. Generate a VAPID key pair with `npx web-push generate-vapid-keys`. Keep the
   private key secret. From the repository root, link the Supabase CLI to the
   project and deploy both functions:

   ```sh
   supabase link --project-ref <project-ref>
   supabase functions deploy manage-push
   supabase functions deploy send-reminders
   ```

2. Add the VAPID keys, a contact subject, and a separate random scheduler
   secret to Supabase Function secrets. For example:

   ```sh
   supabase secrets set \
     VAPID_PUBLIC_KEY='<public-key>' \
     VAPID_PRIVATE_KEY='<private-key>' \
     VAPID_SUBJECT='mailto:<contact-email>' \
     PUSH_SCHEDULER_SECRET='<long-random-secret>'
   ```

   Keep these values out of the repository. Supabase provides the project URL
   and service-role key to Edge Functions automatically.

3. In the Supabase Dashboard, enable the `pg_cron`, `pg_net`, and `Vault`
   extensions. In the SQL Editor, save the same scheduler secret to Vault:

   ```sql
   select vault.create_secret(
     '<long-random-secret>',
     'pulselog_push_scheduler_secret'
   );
   ```

4. Schedule the sender to run once per minute. Replace `<project-ref>` with the
   reference used in `supabase-config.js`:

   ```sql
   select cron.schedule(
     'pulselog-push-reminders',
     '* * * * *',
     $$
       select net.http_post(
         url := 'https://<project-ref>.supabase.co/functions/v1/send-reminders',
         headers := jsonb_build_object(
           'Content-Type', 'application/json',
           'Authorization', 'Bearer ' || (
             select decrypted_secret
             from vault.decrypted_secrets
             where name = 'pulselog_push_scheduler_secret'
           )
         ),
         body := '{}'::jsonb
       );
     $$
   );
   ```

5. Users must sign in, allow browser notifications, and enable reminders on
   each device. On some mobile browsers, install PulseLog to the Home Screen
   first. Push delivery depends on browser and operating-system support; the
   browser may delay delivery, and the device must be online. Disabling
   reminders or logging out removes that device's server-side subscription.
