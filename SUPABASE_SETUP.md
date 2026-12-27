# Supabase account setup

PulseLog uses Supabase Auth for email/phone and password sign-in, and a
row-level-secured table for each account's workouts and profile. The app uses
Supabase's HTTPS APIs directly; no service-role key or server secret belongs in
the browser.

1. Create a Supabase project.
2. In the SQL Editor, run `supabase-setup.sql`.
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
