"use client";

import { useState } from "react";
import { Laptop, LoaderCircle, Trash2 } from "lucide-react";
import clsx from "clsx";
import { getSupabase } from "@/lib/supabase-browser";
import { useNow } from "../_lib/use-now";
import { isOnline, ms, platformLabel, timeAgo } from "../_lib/format";
import type { Computer } from "../_lib/types";
import { button, card } from "../_components/ui";

function ComputerRow({ c, online, now, onRemoved }: { c: Computer; online: boolean; now: number; onRemoved: (id: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const { error: rpcError } = await getSupabase().rpc("remove_computer", { target: c.id });
    if (rpcError) {
      setError("Could not remove it. Try again.");
      setBusy(false);
      return;
    }
    onRemoved(c.id);
  }

  const meta = [c.person, platformLabel(c.platform), c.version ? `v${c.version}` : ""].filter(Boolean);

  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <span
          className={clsx(
            "mt-1.5 size-2.5 shrink-0 rounded-full",
            online ? "bg-[#1f9d55] shadow-[0_0_0_4px_rgba(31,157,85,0.15)]" : "bg-line-2",
          )}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-bold tracking-tight">{c.name}</p>
          <p className="mt-0.5 truncate text-[13px] text-muted">
            {meta.join(" · ")}
            {meta.length ? " · " : ""}
            <span className={online ? "font-semibold text-ok" : undefined}>
              {online ? "Online" : c.last_seen_at ? `Offline, seen ${timeAgo(c.last_seen_at, now)}` : "Not seen yet"}
            </span>
          </p>
          {c.home_dir ? <p className="mt-0.5 truncate font-mono text-xs text-muted">{c.home_dir}</p> : null}
        </div>
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={button("ghost", "sm", "text-muted hover:text-bad")}
            aria-label={`Remove ${c.name}`}
          >
            <Trash2 className="size-4" aria-hidden />
            <span className="hidden sm:inline">Remove</span>
          </button>
        ) : null}
      </div>
      {confirming ? (
        <div className="mt-3 rounded-xl border border-bad/20 bg-bad-soft p-3" role="group" aria-label={`Remove ${c.name}`}>
          <p className="text-sm text-bad">
            Remove <span className="font-semibold">{c.name}</span>? Bridge stops working there at once.
          </p>
          {error ? <p className="mt-1 text-sm font-semibold text-bad">{error}</p> : null}
          <div className="mt-2.5 flex gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={button("outline", "sm")} disabled={busy}>
              Cancel
            </button>
            <button type="button" onClick={remove} className={button("danger", "sm")} disabled={busy}>
              {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
              Remove
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function ComputersCard({ computers, onRemoved }: { computers: Computer[]; onRemoved: (id: string) => void }) {
  const now = useNow(5000);
  const rows = computers
    .map((c) => ({ c, online: isOnline(c, now) }))
    .sort((a, b) => Number(b.online) - Number(a.online) || (ms(a.c.created_at) ?? 0) - (ms(b.c.created_at) ?? 0));
  const onlineCount = rows.filter((r) => r.online).length;

  return (
    <section aria-labelledby="computers-title" className={clsx(card, "p-5 sm:p-6")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="computers-title" className="text-xl font-bold tracking-tight">
          Your computers
        </h2>
        {computers.length ? (
          <p className="text-[13px] text-muted">
            <span className="font-semibold text-ok">{onlineCount} online</span> of {computers.length}
          </p>
        ) : null}
      </div>
      {rows.length ? (
        <ul className="mt-5 max-h-[26rem] divide-y divide-line overflow-auto pr-1">
          {rows.map(({ c, online }) => (
            <ComputerRow key={c.id} c={c} online={online} now={now} onRemoved={onRemoved} />
          ))}
        </ul>
      ) : (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-dashed border-line-2 p-4">
          <Laptop className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />
          <p className="text-[15px] leading-snug text-muted">
            No computers yet. Make an invite and send the line to the person at that computer.
          </p>
        </div>
      )}
    </section>
  );
}
