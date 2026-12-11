"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase-browser";

// Files and screenshots live in the private "transfers" bucket. Row level security lets
// an owner read only the folders of their own requests, so we ask for short-lived links.
const cache = new Map<string, { url: string; expires: number }>();
const pending = new Map<string, Promise<string | null>>();

export function signedUrl(path: string, download?: string): Promise<string | null> {
  const key = `${path}\u0000${download ?? ""}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now() + 60_000) return Promise.resolve(hit.url);
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const p = getSupabase()
    .storage.from("transfers")
    .createSignedUrl(path, 3600, download ? { download } : undefined)
    .then(({ data, error }) => {
      pending.delete(key);
      if (error || !data?.signedUrl) return null;
      cache.set(key, { url: data.signedUrl, expires: Date.now() + 3600_000 });
      return data.signedUrl;
    })
    .catch(() => {
      pending.delete(key);
      return null;
    });
  pending.set(key, p);
  return p;
}

export function useSignedUrl(path: string | null | undefined, download?: string) {
  const key = path ? `${path}\u0000${download ?? ""}` : "";
  const [state, setState] = useState<{ key: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!path) return;
    let active = true;
    signedUrl(path, download).then((url) => {
      if (active) setState({ key: `${path}\u0000${download ?? ""}`, url });
    });
    return () => {
      active = false;
    };
  }, [path, download]);

  if (!key) return { url: null, loading: false, failed: false };
  if (!state || state.key !== key) return { url: null, loading: true, failed: false };
  return { url: state.url, loading: false, failed: !state.url };
}
