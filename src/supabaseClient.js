import { createClient } from '@supabase/supabase-js'

// Supabase is wired ONLY through environment variables.
// Local: copy .env.example to .env and fill it in.
// Vercel: Project Settings > Environment Variables (same two names).
// Never commit real keys, and never use the service_role key in this app.
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  console.warn(
    'FairShare: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set. ' +
      'Copy .env.example to .env (local) or add them in Vercel > Environment Variables.'
  )
}

export const supabase = createClient(url || 'https://placeholder.supabase.co', anonKey || 'placeholder')
export const isConfigured = Boolean(url && anonKey && !url.includes('placeholder'))
