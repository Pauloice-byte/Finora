# Finora — Supabase-connected PWA

Finora is a responsive personal-finance and life-planning PWA. This build includes email/password authentication, email verification handling, password recovery, per-user Supabase persistence, and an admin dashboard that requests aggregate metrics only.

## Deploy

1. Upload the contents of this folder to the root of the GitHub repository.
2. Deploy the repository through Vercel. The app is a static PWA; no Vercel environment variables are required because the Supabase URL and publishable key are in `assets/js/config.js`.
3. In Supabase → Authentication → URL Configuration, set the Site URL to your Vercel deployment URL and add the matching redirect URL (for example `https://your-project.vercel.app/**`).
4. In Supabase → Authentication → Providers, enable Email. Configure SMTP before production use; the default email service has sending limits.
5. The `config.js` file must contain the Supabase Project URL and the public publishable/anon key. Never put a `service_role` or secret key in browser code.

## Database

The `supabase/schema.sql` file creates the complete database for a fresh installation. For your existing installation, run `supabase/monthly_planner_migration.sql` in Supabase → SQL Editor before deploying this upgrade. The migration only adds the monthly planner tables, policies, indexes and ownership safeguards; it does not drop or rewrite existing records. The complete schema is designed to be re-runnable.

Tables used by the app:
- `profiles`
- `transactions`
- `budgets`
- `savings_goals`
- `notes`
- `calendar_events`
- `admin_roles`
- `usage_events` (reserved for minimal feature telemetry)
- `planner_items` (monthly expenses, tasks, deadlines, priorities and carry-forward)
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
- The monthly planning workspace supports planned expenses, actual payment checklists, task checklists, urgency levels, deadlines, editing, deletion and carrying unfinished items into the next month. Marking an expense as paid creates its actual expense transaction; reopening it removes that linked transaction. Transaction records can also be edited and deleted. The app calculates the expected remaining amount (recorded income minus planned expenses) separately from the current-month net cash movement (recorded income minus actual expenses). Totals only combine records in the selected primary currency; automatic foreign-exchange conversion is not included. Export, account deletion, company workspaces, push notifications and AI advice integration are not yet included.

## Verification still required before production

This ZIP can be syntax-checked locally, but it has not been authenticated against your live Supabase project from this environment. Before inviting users, test:
1. Sign up and email confirmation.
2. Sign in, sign out and password recovery.
3. Create one transaction, budget, savings goal, note and calendar event; refresh and verify they remain.
4. Register a second account and confirm it cannot see the first account's data.
5. Promote the admin account and confirm it sees aggregate counts only.
6. Run the updated `supabase/schema.sql` before using the monthly planner; then create a planned expense and a task, test urgency/deadlines, mark an expense paid, and confirm one linked transaction is created. Reopen it and confirm the linked transaction is removed.
7. Test carrying an unfinished item into the next month, editing/deleting a planner item and editing/deleting a transaction.
8. Test mobile layout and PWA installation on the target devices.
