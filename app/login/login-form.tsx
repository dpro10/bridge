"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { getSupabase } from "@/lib/supabase-browser";
import { nextPath } from "../_lib/use-session";
import { button, fieldLabel, input } from "../_components/ui";

function plainError(message: string): string {
  if (/invalid login credentials/i.test(message)) return "That email and password do not match an account.";
  if (/email not confirmed/i.test(message)) return "This email is not confirmed yet.";
  if (/rate limit|too many/i.test(message)) return "Too many tries. Wait a minute and try again.";
  return message || "Could not sign in. Try again.";
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) router.replace(nextPath());
      })
      .catch(() => {});
  }, [router]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { error: signInError } = await getSupabase().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(plainError(signInError.message));
        setBusy(false);
        return;
      }
      router.replace(nextPath());
    } catch {
      setError("Could not reach Bridge. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div>
        <label htmlFor="email" className={fieldLabel}>
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={input}
        />
      </div>
      <div>
        <label htmlFor="password" className={fieldLabel}>
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={input}
        />
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-bad/20 bg-bad-soft px-4 py-3 text-[15px] text-bad">
          {error}
        </p>
      ) : null}

      <button type="submit" disabled={busy} className={button("accent", "lg", "w-full")}>
        {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : null}
        {busy ? "Signing in" : "Sign in"}
        {busy ? null : <ArrowRight className="size-4" aria-hidden />}
      </button>

      <p className="text-center text-[15px] text-muted">
        New to Bridge?{" "}
        <Link href="/signup" className="font-semibold text-ink underline underline-offset-4 hover:text-accent-ink">
          Make an account
        </Link>
      </p>
    </form>
  );
}
