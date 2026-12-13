// Hosted Edge entry point. Built-in Deno/Web APIs, no dependencies.
import { createHandler, createSupabaseAdapter } from './protocol.mjs';
const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
// JSON array of exact origins; singular setting remains compatible during rollout.
const origins = Deno.env.get('MMP_ALLOWED_ORIGINS');
const allowedOrigin = origins ? JSON.parse(origins) : Deno.env.get('MMP_ALLOWED_ORIGIN');
if (!url || !serviceKey || !allowedOrigin) {
  throw new Error('MMP_ENV');
}
Deno.serve(createHandler(createSupabaseAdapter({ url, serviceKey }), allowedOrigin));
