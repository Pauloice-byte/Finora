import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Authentication required' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(token);
  if (authError || !user) return json({ error: 'Invalid session' }, 401);
  const body = await req.json().catch(() => ({}));
  const title = String(body.title || 'Finora');
  const message = String(body.body || 'Tens uma nova notificação.');
  if (title.length > 80 || message.length > 220) return json({ error: 'Notification text too long' }, 400);
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')!, privateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;
  if (!publicKey || !privateKey) return json({ error: 'VAPID keys not configured' }, 500);
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@finora.app', publicKey, privateKey);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: subs, error } = await admin.from('push_subscriptions').select('id,endpoint,p256dh,auth').eq('user_id', user.id);
  if (error) return json({ error: error.message }, 500);
  let sent = 0;
  for (const sub of subs || []) {
    try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ title, body: message, tag: 'finora-test', url: '/' }), { TTL: 60 }); sent++; }
    catch (e) { const code = (e as {statusCode?:number}).statusCode; if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', sub.id); }
  }
  return json({ ok: true, sent });
});
