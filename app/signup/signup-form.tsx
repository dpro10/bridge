"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { getSupabase } from "@/lib/supabase-browser";
import { button, fieldLabel, input } from "../_components/ui";

export function SignupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);

  useEffect(() => {
    getSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) router.replace("/dashboard");
      })
      .catch(() => {});
  }, [router]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNeedsSignIn(false);
    try {
      const res = await fetch("/api/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(body.error || "Could not create the account. Try again.");
        if (res.status === 409) setNeedsSignIn(true);
        setBusy(false);
        return;
      }
      const { error: signInError } = await getSupabase().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError("Your account is ready, but signing in failed. Sign in to continue.");
        setNeedsSignIn(true);
        setBusy(false);
        return;
      }
      router.replace("/dashboard");
    } catch {
      setError("Could not reach Bridge. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate={false} className="space-y-5">
      <div>
        <label htmlFor="name" className={fieldLabel}>
          Your name
        </label>
        <input
          id="name"
          name="name"
          autoComplete="name"
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={input}
          aria-describedby="name-hint"
        />
        <p id="name-hint" className="mt-1.5 text-sm text-muted">
          Shown on the popups your AI sends, like &ldquo;Sam&apos;s AI wants to run a command.&rdquo;
        </p>
      </div>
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
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={input}
          aria-describedby="password-hint"
        />
        <p id="password-hint" className="mt-1.5 text-sm text-muted">
          At least 8 characters.
        </p>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-bad/20 bg-bad-soft px-4 py-3 text-[15px] text-bad">
          {error}{" "}
          {needsSignIn ? (
            <Link href="/login" className="font-semibold underline underline-offset-2">
              Sign in
            </Link>
          ) : null}
        </div>
      ) : null}

      <button type="submit" disabled={busy} className={button("accent", "lg", "w-full")}>
        {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : null}
        {busy ? "Creating your account" : "Create account"}
        {busy ? null : <ArrowRight className="size-4" aria-hidden />}
      </button>

      <p className="text-center text-[15px] text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-ink underline underline-offset-4 hover:text-accent-ink">
          Sign in
        </Link>
      </p>
    </form>
  );
}
