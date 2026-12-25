# Finora — development build 0.1

A responsive, installable PWA prototype for personal finance and everyday planning. The current build uses synthetic demo data and browser local storage. Supabase integration points and an initial PostgreSQL/RLS schema are included, but real authentication and cloud persistence are not yet wired into the UI.

## Run locally

Because this uses JavaScript modules and a service worker, serve the folder over HTTP rather than opening `index.html` directly.

```bash
python -m http.server 8000
```

Open `http://localhost:8000`.

## Supabase setup

1. Create a Supabase project on the Free plan.
2. Open **SQL Editor** and run `supabase/schema.sql`.
3. In **Project Settings → API**, copy the Project URL and anon/publishable key.
4. Put those two public values in `assets/js/config.js`.
5. Never put the `service_role` key in frontend code.

The current UI remains in demo mode until the Supabase URL and anon key are configured. The real auth screens and CRUD synchronization are the next implementation milestone; this prototype does not yet write personal records to Supabase.

## First administrator

After the real signup/authentication flow is added and the admin account has been created, use the SQL Editor to run the promotion statement at the bottom of `supabase/schema.sql`, replacing the example email with the administrator's actual email. Do not provide a self-service admin role selector in the frontend.

## Privacy model

- Personal tables have Row Level Security enabled and owner-only policies.
- `admin_roles` is separate from user-editable profile data.
- The admin overview RPC returns aggregate counts only; it does not return balances, salaries, transaction amounts, descriptions, notes or email addresses.
- `usage_events` is intentionally limited to feature name, user UUID and timestamp. Do not add financial values or note contents to telemetry.
- The admin dashboard in this prototype displays synthetic sample statistics only.

## Current scope

Working in demo mode: dashboard, transactions, budgets, savings goals, calendar, notes, spending insights, financial learning cards, settings, light/dark theme, and installable PWA shell.

Not yet implemented: real Supabase signup/login, email verification and password reset, cloud CRUD/sync, real admin authentication, notifications delivery, AI advice API, multi-currency conversion rates, company workspaces, production security review, automated tests and app-store packaging.

## Before real users

- Complete authentication and account recovery.
- Wire every data operation to Supabase and test RLS with at least two unrelated users.
- Add server-side rate limiting and abuse controls where appropriate.
- Configure email confirmation, redirect URLs and allowed origins.
- Add backup/export and account deletion workflows.
- Perform dependency, accessibility, security and mobile-device testing.
- Obtain professional review of financial, privacy and Angola-specific legal/tax wording.
