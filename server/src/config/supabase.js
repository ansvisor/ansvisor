import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { logger } from '../lib/logger.js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  logger.fatal('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables');
  process.exit(1);
}

// Admin client with service role key — bypasses RLS, use only on server side
const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

/**
 * Create the public (RLS-respecting) Supabase client only when an anon key is
 * explicitly provided. Never fall back to the service role key, which would
 * silently bypass Row-Level Security.
 */
export function createAnonSupabaseClient({ url, anonKey, create = createClient } = {}) {
  if (!url || !anonKey) {
    logger.warn('SUPABASE_ANON_KEY is not set; public RLS-respecting Supabase client is disabled');
    return null;
  }
  return create(url, anonKey);
}

// Public client with anon key — respects RLS (null if SUPABASE_ANON_KEY is unset)
const supabase = createAnonSupabaseClient({ url: supabaseUrl, anonKey: supabaseAnonKey });

export { supabaseAdmin, supabase };
export default supabaseAdmin;
