"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, LoaderCircle, Plus, Trash2, TriangleAlert } from "lucide-react";
import clsx from "clsx";
import { getSupabase } from "@/lib/supabase-browser";
import { useNow } from "../_lib/use-now";
import { timeAgo } from "../_lib/format";
import type { ApiKeyRow } from "../_lib/types";
import { CodeLine, CopyButton } from "../_components/copy-button";
import { button, card } from "../_components/ui";

function KeyItem({ k, now, onDeleted }: { k: ApiKeyRow; now: number; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const { error: delError } = await getSupabase().from("api_keys").delete().eq("id", k.id);
    setBusy(false);
    if (delError) {
      setError("Could not delete it. Try again.");
      return;
    }
    onDeleted();
  }

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <KeyRound className="size-4 shrink-0 text-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[15px] font-semibold">brg_...{k.hint}</p>
          <p className="text-[13px] text-muted">
            Made {timeAgo(k.created_at, now)} · {k.last_used_at ? `last used ${timeAgo(k.last_used_at, now)}` : "not used yet"}
          </p>
        </div>
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={button("ghost", "sm", "text-muted hover:text-bad")}
            aria-label={`Delete the key ending in ${k.hint}`}
          >
            <Trash2 className="size-4" aria-hidden />
            <span className="hidden sm:inline">Delete</span>
          </button>
        ) : null}
      </div>
      {confirming ? (
        <div className="mt-2.5 rounded-xl border border-bad/20 bg-bad-soft p-3" role="group" aria-label="Delete key">
          <p className="text-sm text-bad">Delete this key? Any app using it stops working.</p>
          {error ? <p className="mt-1 text-sm font-semibold text-bad">{error}</p> : null}
          <div className="mt-2.5 flex gap-2">
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={button("outline", "sm")}>
              Cancel
            </button>
            <button type="button" onClick={remove} disabled={busy} className={button("danger", "sm")}>
              {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
              Delete
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function ConnectAiCard({ uid }: { uid: string }) {
  const now = useNow(5000);
  const [keys, setKeys] = useState<ApiKeyRow[] | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await getSupabase()
      .from("api_keys")
      .select("id,hint,created_at,last_used_at")
      .eq("owner_id", uid)
      .order("created_at", { ascending: false });
    if (!loadError) setKeys((data ?? []) as ApiKeyRow[]);
  }, [uid]);

  useEffect(() => {
    let active = true;
    const run = () => {
      if (active) void load();
    };
    run();
    // "Last used" changes whenever your AI calls Bridge.
    const t = setInterval(run, 30_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [load]);

  async function create() {
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await getSupabase().rpc("create_api_key");
    setBusy(false);
    if (rpcError || typeof data !== "string") {
      setError("Could not make a key. Try again.");
      return;
    }
    setNewKey(data);
    void load();
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const mcpUrl = `${origin}/api/mcp`;

  return (
    <section aria-labelledby="connect-title" className={clsx(card, "p-5 sm:p-6")}>
      <h2 id="connect-title" className="text-xl font-bold tracking-tight">
        Connect your AI
      </h2>
      <p className="mt-1.5 text-[15px] leading-snug text-muted">
        Make a key, then add Bridge to Claude Code with one command.
      </p>

      {newKey ? (
        <div className="mt-5 space-y-4 rounded-2xl border border-line bg-paper p-4 motion-safe:animate-rise">
          <p className="flex items-start gap-2 text-sm font-semibold text-accent-ink">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            Copy it now. This is the only time you will see this key.
          </p>
          <div className="flex items-center gap-2 rounded-xl border border-line-2 bg-card py-1.5 pr-1.5 pl-3">
            <code className="min-w-0 flex-1 font-mono text-[13px] [overflow-wrap:anywhere]">{newKey}</code>
            <CopyButton text={newKey} label="Copy key" />
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-ink-2">Claude Code: run this in your terminal</p>
            <CodeLine
              size="sm"
              what="the Claude Code command"
              text={`claude mcp add --transport http --scope user bridge ${mcpUrl} --header "Authorization: Bearer ${newKey}"`}
            />
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-ink-2">Other apps that take an MCP link</p>
            <CodeLine size="sm" what="the MCP link" text={`${mcpUrl}?key=${newKey}`} />
          </div>
          <button type="button" onClick={() => setNewKey(null)} className={button("ink", "sm")}>
            I copied it
          </button>
        </div>
      ) : (
        <button type="button" onClick={create} disabled={busy} className={button("accent", "md", "mt-5 w-full sm:w-auto")}>
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
          Create key
        </button>
      )}
      {error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-bad">
          {error}
        </p>
      ) : null}

      <div className="mt-6">
        <p className="label-caps text-muted">Your keys</p>
        {keys === null ? (
          <p className="mt-2 text-sm text-muted">Loading keys</p>
        ) : keys.length ? (
          <ul className="mt-3 divide-y divide-line">
            {keys.map((k) => (
              <KeyItem key={k.id} k={k} now={now} onDeleted={() => void load()} />
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">No keys yet.</p>
        )}
      </div>
    </section>
  );
}
