/*
 * Finora Supabase configuration.
 * The publishable key is intended for client-side use.
 * NEVER put a Supabase service_role or secret key in frontend code.
 * Keep Row Level Security (RLS) enabled on every user-data table.
 */
export const SUPABASE_URL = 'https://hkhjhgpblknxttfmkdja.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_7JDyN0FZnFUgbRg47rHgaQ_6BSrk5mH';
export const DEMO_MODE = false;

// Generate a VAPID key pair for Web Push and paste the public key here. Keep the private key only in Supabase secrets.
export const VAPID_PUBLIC_KEY = 'SUBSTITUIR_PELA_CHAVE_PUBLICA_VAPID';
