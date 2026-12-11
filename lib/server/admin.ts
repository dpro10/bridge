import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only Supabase client with the secret key. Never import this from a client component.
let client: SupabaseClient | null = null;

export function admin(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new Error("Supabase is not configured on the server.");
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return client;
}

export const SITE = process.env.BRIDGE_SITE_URL || "https://bridgeai-app.vercel.app";

export function fail(status: number, error: string) {
  return Response.json({ error }, { status });
}

export function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
