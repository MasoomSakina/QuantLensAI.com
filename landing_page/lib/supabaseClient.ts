import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  const envUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const envKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Validate URL format; fallback to a mock localhost URL for build/dev prerendering
  const isValidUrl = envUrl && (envUrl.startsWith('http://') || envUrl.startsWith('https://'));
  const supabaseUrl = isValidUrl ? envUrl : 'https://placeholder.supabase.co';
  const supabaseAnonKey = envKey && envKey !== 'your_supabase_anon_key' ? envKey : 'mock-anon-key';

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}