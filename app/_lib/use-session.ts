"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase-browser";

// Returns the signed-in session, or sends the browser to /login when there is none.
export function useRequiredSession(): Session | null {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    let active = true;
    const toLogin = () => {
      const next = window.location.pathname;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    };

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) setSession(data.session);
      else toLogin();
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (!active) return;
      if (event === "SIGNED_OUT") {
        router.replace("/");
        return;
      }
      if (s) setSession(s);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [router]);

  return session;
}

// Where to go after signing in: only our own signed-in pages are allowed.
export function nextPath(): string {
  if (typeof window === "undefined") return "/dashboard";
  const next = new URLSearchParams(window.location.search).get("next");
  return next === "/live" || next === "/dashboard" ? next : "/dashboard";
}
