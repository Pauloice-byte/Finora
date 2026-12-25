# Finora — Supabase-connected PWA

Finora is a responsive personal-finance and life-planning PWA. This build includes email/password authentication, email verification handling, password recovery, per-user Supabase persistence, and an admin dashboard that requests aggregate metrics only.

## Deploy

1. Upload the contents of this folder to the root of the GitHub repository.
2. Deploy the repository through Vercel. The app is a static PWA; no Vercel environment variables are required because the Supabase URL and publishable key are in `assets/js/config.js`.
3. In Supabase → Authentication → URL Configuration, set the Site URL to your Vercel deployment URL and add the matching redirect URL (for example `https://your-project.vercel.app/**`).
4. In Supabase → Authentication → Providers, enable Email. Configure SMTP before production use; the default email service has sending limits.
5. The `config.js` file must contain the Supabase Project URL and the public publishable/anon key. Never put a `service_role` or secret key in browser code.

## Database

The `supabase/schema.sql` file creates the complete database for a fresh installation. For your existing installation, run `supabase/monthly_planner_migration.sql` in Supabase → SQL Editor before deploying this upgrade. The migration adds the monthly planner tables, policies, indexes, ownership safeguards and task recurrence setting; it does not drop or rewrite existing records. The complete schema is designed to be re-runnable.

Tables used by the app:
- `profiles`
- `transactions`
- `budgets`
- `savings_goals`
- `notes`
- `calendar_events`
- `admin_roles`
- `usage_events` (reserved for minimal feature telemetry)
- `push_subscriptions` (device push endpoints, private per user)
- `planner_items` (monthly expenses, life tasks, deadlines, priorities, carry-forward and daily/weekly/monthly recurrence)
- `monthly_plan_settings` (optional monthly spending limit)

Every financial record is scoped to the authenticated user's UUID. The browser never receives the service-role key. The app does not import the old demo/localStorage data into a user's account.

## Create the first administrator

1. Register your account through the deployed Finora sign-up screen.
2. Confirm the email if email confirmation is enabled, then sign in.
3. In Supabase → SQL Editor, run the following statement after replacing the email with the administrator's exact email address:

```sql
insert into public.admin_roles (user_id, role)
select id, 'admin'
from auth.users
where email = 'YOUR_ADMIN_EMAIL'
on conflict (user_id) do update set role = excluded.role;
```

The admin menu is shown only when the signed-in user's own `admin_roles` row has role `admin`. The RPC also checks the role server-side. The dashboard displays counts only, not individual users' financial records.

## Local development

Serve this directory over HTTP (do not open `index.html` directly):

```bash
python -m http.server 8000
```

Open `http://localhost:8000`.

## Data and security notes

- Supabase Row Level Security must remain enabled on every user-data table.
- Personal records are accessed only with the authenticated user's session; RLS enforces ownership.
- Admin users do not get access to transactions, balances, notes, or other private user records.
- No service-role key is used in the frontend.
- Old browser demo data is deliberately not migrated or copied into cloud accounts.
- Password reset uses the redirect URL configured in Supabase Auth.
- Currency selection changes display and the currency used for new records; this build does not perform exchange-rate conversion.
- The monthly planning workspace has a dedicated income ledger (salary, debt received, bonuses, extra income and custom sources), an expense list, a user-defined spending limit, actual payment checklists, urgency levels, deadlines, editing, deletion and carrying unfinished expenses into the next month. The former Notes navigation is now a personal Tasks & Routine area; existing notes are preserved in Supabase and are not deleted by this update. One-off tasks and daily, weekly or monthly recurring routines can be managed there; completing a recurring task automatically creates its next occurrence. Marking an expense as paid creates its actual expense transaction; reopening it removes that linked transaction. Transaction records can also be edited and deleted. The app calculates the expected remaining amount (recorded income minus planned expenses) separately from the current-month net cash movement (recorded income minus actual expenses). Totals only combine records in the selected primary currency; automatic foreign-exchange conversion is not included. Export, account deletion, company workspaces and AI advice integration are not yet included. Web Push and native notification scheduling are included in this upgrade, subject to the server and device setup below.

## Verification still required before production

This ZIP can be syntax-checked locally, but it has not been authenticated against your live Supabase project from this environment. Before inviting users, test:
1. Sign up and email confirmation.
2. Sign in, sign out and password recovery.
3. Create one transaction, budget, savings goal, note and calendar event; refresh and verify they remain.
4. Register a second account and confirm it cannot see the first account's data.
5. Promote the admin account and confirm it sees aggregate counts only.
6. Run `supabase/monthly_planner_migration.sql` on an existing installation before using the updated planner (or the complete `supabase/schema.sql` for a fresh installation); then add a salary, a bonus and a custom income source, create a planned expense and a personal task, test urgency/deadlines and recurring tasks, mark an expense paid, and confirm one linked transaction is created. Reopen it and confirm the linked transaction is removed.
7. Test carrying an unfinished item into the next month, editing/deleting a planner item and editing/deleting a transaction.
8. Test mobile layout and PWA installation on the target devices.


## Daily-life workspace (new)

This upgrade adds a personal daily workspace alongside the finance features:

- **O meu dia:** today's tasks from the personal task planner plus today's calendar events. Completing a recurring task creates its next occurrence.
- **Lista de compras:** an active shopping list with a budget, quantities, estimated prices, purchased checkboxes, running totals and an over-budget confirmation.
- **Espaços partilhados:** create a group, share its invite code, assign tasks to members, mark tasks done and comment. Task, comment and membership changes use Supabase Realtime when enabled.
- **Notas:** private personal notes using the existing notes table, preserving any notes already saved in the account.
- **Ferramentas:** calculator, timer, stopwatch and routine alarms.

### Required database migration for this upgrade

After deploying the files, open **Supabase → SQL Editor**, create a new query, paste the complete contents of `supabase/life_tools_migration.sql`, and run it. This creates the new private tables, row-level security policies and the secure invite-code join function. Personal notes continue using the existing private `notes` table, so existing note records are preserved. It does not delete or modify existing transactions, budgets, goals, notes, calendar events or planner items.

For shared-space live updates, the migration also attempts to add the shared task, comment and membership tables to the `supabase_realtime` publication. If the project does not have Realtime enabled, members can still refresh the space to load changes.

### Alarm limitation

The first alarm implementation was an in-app reminder. The notification upgrade below adds server-sent Web Push for closed-PWA alerts and Capacitor local notification scheduling in the native wrapper. These are more reliable than an in-page timer, but they are still not yet a fully equivalent alarm-clock replacement with a guaranteed looping sound, full-screen ringing UI, snooze/stop controls and reboot/battery edge-case validation. Keep the phone's native alarm as backup until physical-device tests pass.

### Shopping list calculation

The running estimate is quantity × estimated unit price. The app warns and asks for confirmation if a new item would take the list above its budget; the user can still override the warning because estimated prices may change in the shop.


## Push notifications (required setup)

The browser subscription alone is not enough: Web Push needs a VAPID key pair and a server-side sender.

1. Generate a VAPID key pair on a computer with Node.js:

   ```bash
   npx web-push generate-vapid-keys
   ```

2. Copy the **public** key into `VAPID_PUBLIC_KEY` in `assets/js/config.js`. The private key must never be put in frontend code or GitHub.
3. In Supabase SQL Editor, run `supabase/notifications_migration.sql`.
4. Install/login to the Supabase CLI and deploy the Edge Function:

   ```bash
   supabase login
   supabase link --project-ref hkhjhgpblknxttfmkdja
   supabase functions deploy process-alarms --no-verify-jwt
   supabase functions deploy send-test-push
   ```

5. Set the Edge Function secrets (use the VAPID values from step 1 and generate a long random CRON_SECRET):

   ```bash
   supabase secrets set VAPID_PUBLIC_KEY="YOUR_PUBLIC_KEY" VAPID_PRIVATE_KEY="YOUR_PRIVATE_KEY" VAPID_SUBJECT="mailto:YOUR_SUPPORT_EMAIL" CRON_SECRET="YOUR_LONG_RANDOM_SECRET"
   ```

6. Open `supabase/cron_setup.sql`, replace the project URL and CRON secret placeholders, and run it in SQL Editor. It schedules alarm delivery checks every minute. If Vault/pg_cron/pg_net are not enabled in your Supabase project, enable those extensions or configure the same one-minute HTTP schedule from Supabase Cron.
7. Deploy the updated site. On each device, sign in, open Ferramentas → Alarmes das rotinas and choose **Activar push neste dispositivo**. Repeat on every device that should receive notifications.

The scheduled sender checks each user's alarm in that alarm's saved time zone and sends a Web Push notification to their subscribed devices, even when the PWA is closed, provided the OS/browser allows background push. One-time alarms are disabled after delivery. Shared-space task assignments, task status changes and comments are also placed in a server-side push queue and delivered to subscribed members. Web Push uses the operating system's notification sound; it is not a guaranteed wake-up alarm.

## Native Android/iOS notifications and alarm scheduling

This repository now includes Capacitor configuration and `native/README.md`. Run `npm install`, then `npm run cap:prepare`, `npx cap add android`, `npm run cap:sync:android`, and follow `native/README.md`. The app schedules native local notifications while the app is closed. Android exact-alarm permission and OPPO/ColorOS background/battery settings must be allowed. iOS supports scheduled local notifications but does not promise an Android-style exact full-screen alarm.

**Do not remove your existing phone alarm yet.** The current implementation can deliver scheduled notifications when Finora is closed, but it is not yet a fully equivalent alarm-clock replacement with a guaranteed looping sound, full-screen ringing UI, snooze/stop flow and reboot/battery edge-case validation. That requires a dedicated native alarm implementation and physical-device testing. Keep the phone's native alarm as backup until those tests pass.

## Shopping-to-finance integration and budget guidance

When a user finalises a shopping list, Finora asks for the actual amount paid, creates one Alimentação expense in Movimentos, then archives the list. The Orçamentos page is now described as category-level spending control; it highlights category limits from 80% usage and above. The monthly plan remains the overall spending ceiling.
