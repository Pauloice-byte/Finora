-- Run after deploying the process-alarms Edge Function and storing two Vault secrets.
-- Replace the values below with your project URL and a long random secret.
-- The same CRON_SECRET must be configured in Supabase Edge Function secrets.
select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'finora_project_url');
select vault.create_secret('REPLACE_WITH_A_LONG_RANDOM_CRON_SECRET', 'finora_cron_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid)
from cron.job
where jobname = 'finora-process-alarms';

select cron.schedule(
  'finora-process-alarms',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='finora_project_url') || '/functions/v1/process-alarms',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='finora_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
