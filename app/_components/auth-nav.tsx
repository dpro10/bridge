"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getSupabase } from "@/lib/supabase-browser";
import { button } from "./ui";

// Sign in / Sign up, or a way back to the dashboard when this browser is signed in.
export function AuthNav({ size = "sm" }: { size?: "sm" | "lg" }) {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    getSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (active) setSignedIn(Boolean(data.session));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (signedIn) {
    return (
      <Link href="/dashboard" className={button("accent", size === "lg" ? "lg" : "sm")}>
        Open your dashboard
        <ArrowRight className="size-4" aria-hidden />
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Link href="/login" className={button(size === "lg" ? "outline" : "ghost", size === "lg" ? "lg" : "sm")}>
        Sign in
      </Link>
      <Link href="/signup" className={button("accent", size === "lg" ? "lg" : "sm")}>
        Sign up
        {size === "lg" ? <ArrowRight className="size-4" aria-hidden /> : null}
      </Link>
    </div>
  );
}
