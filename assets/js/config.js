/*
 * Finora Supabase configuration.
 * The publishable key is intended for client-side use.
 * NEVER put a Supabase service_role or secret key in frontend code.
 * Keep Row Level Security (RLS) enabled on every user-data table.
 */
export const SUPABASE_URL = 'https://hkhjhgpblknxttfmkdja.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_7JDyN0FZnFUgbRg47rHgaQ_6BSrk5mH';
export const DEMO_MODE = !(SUPABASE_URL && SUPABASE_ANON_KEY);
