import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const cronSecret = Deno.env.get('CRON_SECRET') || '';
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) return json({ error: 'Unauthorized' }, 401);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')!;
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;
  const subject = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@finora.app';
  if (!url || !serviceKey || !publicKey || !privateKey) return json({ error: 'Missing server configuration' }, 500);

  webpush.setVapidDetails(subject, publicKey, privateKey);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: alarms, error } = await admin.from('alarms').select('id,user_id,alarm_time,label,repeat_type,time_zone,last_triggered_at,enabled').eq('enabled', true);
  if (error) return json({ error: error.message }, 500);

  let delivered = 0, skipped = 0, failed = 0;
  for (const alarm of alarms || []) {
    const zone = alarm.time_zone || 'Africa/Luanda';
    let parts: Record<string,string> = {};
    try {
      for (const p of new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())) parts[p.type] = p.value;
    } catch { skipped++; continue; }
    const localDate = `${parts.year}-${parts.month}-${parts.day}`;
    const localTime = `${parts.hour}:${parts.minute}`;
    if (localTime !== String(alarm.alarm_time).slice(0,5)) { skipped++; continue; }
    if (alarm.repeat_type === 'weekdays' && ['Sat','Sun'].includes(parts.weekday)) { skipped++; continue; }
    if (alarm.last_triggered_at) {
      const last = new Date(alarm.last_triggered_at);
      const lastDate = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit' }).format(last);
      if (lastDate === localDate) { skipped++; continue; }
    }

    // Claim the occurrence before sending so overlapping cron invocations do not duplicate it.
    const nowIso = new Date().toISOString();
    const update = await admin.from('alarms').update({ last_triggered_at: nowIso, ...(alarm.repeat_type === 'once' ? { enabled: false } : {}) }).eq('id', alarm.id).eq('enabled', true);
    if (update.error) { failed++; continue; }
    const { data: subs, error: subError } = await admin.from('push_subscriptions').select('id,endpoint,p256dh,auth').eq('user_id', alarm.user_id);
    if (subError) { failed++; continue; }
    const payload = JSON.stringify({ title: `Finora · ${alarm.label}`, body: 'Está na hora da tua rotina.', tag: `finora-alarm-${alarm.id}`, url: '/' });
    for (const sub of subs || []) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 60, urgency: 'high' });
        delivered++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('id', sub.id);
        failed++;
      }
    }
  }
  const { data: queued, error: queueError } = await admin.from('push_notification_queue').select('id,user_id,title,body,target_url,attempts').is('sent_at', null).lt('attempts', 5).order('created_at').limit(100);
  if (queueError) return json({ error: queueError.message }, 500);
  let queuedSent = 0;
  for (const item of queued || []) {
    const { data: subs } = await admin.from('push_subscriptions').select('id,endpoint,p256dh,auth').eq('user_id', item.user_id);
    let allDelivered = true;
    for (const sub of subs || []) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ title: item.title, body: item.body, tag: `finora-${item.id}`, url: item.target_url || '/' }), { TTL: 86400, urgency: 'normal' });
        queuedSent++;
      } catch (e) {
        allDelivered = false;
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('id', sub.id);
      }
    }
    // Mark as processed even when there is no registered device; avoid an endless queue.
    if (allDelivered || !(subs || []).length) await admin.from('push_notification_queue').update({ sent_at: new Date().toISOString(), attempts: (item.attempts || 0) + 1 }).eq('id', item.id);
    else await admin.from('push_notification_queue').update({ attempts: (item.attempts || 0) + 1 }).eq('id', item.id);
  }
  return json({ ok: true, alarms_checked: alarms?.length || 0, delivered, queued_delivered: queuedSent, queued: queued?.length || 0, skipped, failed });
});
