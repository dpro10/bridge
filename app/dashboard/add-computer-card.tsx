"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, LoaderCircle, Plus, Users } from "lucide-react";
import clsx from "clsx";
import { getSupabase } from "@/lib/supabase-browser";
import { useNow } from "../_lib/use-now";
import { formatCode, installLines, timeLeft } from "../_lib/format";
import { isOpenInvite } from "../_lib/use-bridge-data";
import type { Computer, InviteRow } from "../_lib/types";
import { CodeLine, CopyButton } from "../_components/copy-button";
import { button, card, input } from "../_components/ui";

type Tab = "one" | "room";

function clampInt(v: string, min: number, max: number, fallback: number) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function AddComputerCard({
  invites,
  refreshInvites,
  onComputerJoined,
}: {
  invites: InviteRow[];
  refreshInvites: () => Promise<void>;
  onComputerJoined: (cb: (c: Computer) => void) => () => void;
}) {
  const now = useNow(1000);
  const [tab, setTab] = useState<Tab>("one");
  const [roomMax, setRoomMax] = useState("50");
  const [roomHours, setRoomHours] = useState("4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shownCode, setShownCode] = useState<string | null>(null);
  const [joined, setJoined] = useState<string[]>([]);
  const shownRef = useRef<string | null>(null);

  // While a code is on screen, say who joined with it.
  useEffect(
    () =>
      onComputerJoined((c) => {
        if (shownRef.current) setJoined((list) => [c.name, ...list].slice(0, 4));
      }),
    [onComputerJoined],
  );

  async function make() {
    setBusy(true);
    setError(null);
    const supabase = getSupabase();
    const res =
      tab === "one"
        ? await supabase.rpc("create_invite")
        : await supabase.rpc("create_room_code", {
            max_uses: clampInt(roomMax, 1, 500, 50),
            hours: clampInt(roomHours, 1, 72, 4),
          });
    setBusy(false);
    if (res.error || typeof res.data !== "string") {
      setError("Could not make a code. Try again.");
      return;
    }
    shownRef.current = res.data;
    setShownCode(res.data);
    setJoined([]);
    await refreshInvites();
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const shown = shownCode ? invites.find((i) => i.code === shownCode) : undefined;
  const shownIsRoom = shown ? shown.max_uses > 1 : tab === "room";
  const shownFull = shown ? Boolean(shown.used_at) || shown.uses >= shown.max_uses : false;
  const others = invites.filter((i) => i.code !== shownCode && isOpenInvite(i, now));
  const lines = shownCode ? installLines(origin, shownCode) : null;

  return (
    <section aria-labelledby="add-title" className={clsx(card, "p-5 sm:p-6")}>
      <h2 id="add-title" className="text-xl font-bold tracking-tight">
        Add a computer
      </h2>
      <p className="mt-1.5 text-[15px] leading-snug text-muted">
        Send one line to the person at that computer. They paste it into Terminal on a Mac or Linux, or PowerShell on
        Windows.
      </p>

      <div role="tablist" aria-label="Kind of code" className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1">
        {(
          [
            ["one", "One computer"],
            ["room", "A whole room"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={clsx(
              "h-9 rounded-lg text-sm font-semibold transition-colors",
              tab === value ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-4">
        {tab === "one" ? (
          <p className="text-sm text-muted">The code works once, for 24 hours.</p>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-muted">
              <span className="mb-1 block font-semibold text-ink">Computers</span>
              <input
                type="number"
                min={1}
                max={500}
                inputMode="numeric"
                value={roomMax}
                onChange={(e) => setRoomMax(e.target.value)}
                className={clsx(input, "h-10 w-24")}
              />
            </label>
            <label className="text-sm text-muted">
              <span className="mb-1 block font-semibold text-ink">Hours</span>
              <input
                type="number"
                min={1}
                max={72}
                inputMode="numeric"
                value={roomHours}
                onChange={(e) => setRoomHours(e.target.value)}
                className={clsx(input, "h-10 w-20")}
              />
            </label>
            <p className="pb-2 text-sm text-muted">One code for a class or a hackathon table.</p>
          </div>
        )}
        <button type="button" onClick={make} disabled={busy} className={button("accent", "md", "mt-4 w-full sm:w-auto")}>
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
          {tab === "one" ? "Make an invite" : "Make a room code"}
        </button>
        {error ? (
          <p role="alert" className="mt-3 text-sm font-semibold text-bad">
            {error}
          </p>
        ) : null}
      </div>

      {shownCode && lines ? (
        <div className="mt-5 rounded-2xl border border-line bg-paper p-4 motion-safe:animate-rise" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="label-caps text-muted">{shownIsRoom ? "Room code" : "Invite code"}</p>
              <p className="mt-1 font-display text-[34px] leading-none tracking-wide">{formatCode(shownCode)}</p>
            </div>
            <CopyButton text={formatCode(shownCode)} label="Copy code" what={formatCode(shownCode)} />
          </div>

          {shownFull && !shownIsRoom ? (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-ok-soft px-3 py-2.5 text-[15px] font-semibold text-ok">
              <CircleCheck className="size-4" aria-hidden />
              {joined[0] ? `${joined[0]} joined.` : "A computer joined with this code."}
            </p>
          ) : (
            <>
              <p className="mt-3 text-sm leading-snug text-muted">
                {shownIsRoom
                  ? `Up to ${shown?.max_uses ?? clampInt(roomMax, 1, 500, 50)} computers can join with it.`
                  : "Works once, for 24 hours."}{" "}
                {shown ? timeLeft(shown.expires_at, now) + "." : null}
              </p>
              <div className="mt-3 space-y-3">
                <div>
                  <p className="mb-1.5 text-[13px] font-semibold text-ink-2">
                    Send this link. It shows the steps for their computer.
                  </p>
                  <CodeLine text={`${origin}/j/${formatCode(shownCode)}`} what="the invite link" size="sm" />
                </div>
                <p className="pt-1 text-[13px] font-semibold text-muted">Or send the line for their computer:</p>
                <div>
                  <p className="mb-1.5 text-[13px] font-semibold text-ink-2">Mac or Linux, in Terminal</p>
                  <CodeLine text={lines.unix} what="the Mac or Linux line" size="sm" />
                </div>
                <div>
                  <p className="mb-1.5 text-[13px] font-semibold text-ink-2">Windows, in PowerShell</p>
                  <CodeLine text={lines.windows} what="the Windows line" size="sm" />
                </div>
              </div>
              {shownIsRoom && shown ? (
                <p className="mt-4 flex items-center gap-2 text-[15px]">
                  <Users className="size-4 text-accent-ink" aria-hidden />
                  <span className="font-bold tabular-nums">{shown.uses}</span>
                  <span className="text-muted">of {shown.max_uses} joined</span>
                  {joined[0] ? <span className="truncate text-muted">· latest: {joined[0]}</span> : null}
                </p>
              ) : (
                <p className="mt-4 flex items-center gap-2 text-sm text-muted">
                  <span className="size-2 rounded-full bg-accent motion-safe:animate-breathe" aria-hidden />
                  Waiting for the computer to join.
                </p>
              )}
            </>
          )}
        </div>
      ) : null}

      {others.length ? (
        <div className="mt-5">
          <p className="label-caps text-muted">Open codes</p>
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
            {others.map((i) => (
              <li key={i.code} className="flex items-center gap-3 px-3 py-2.5">
                <span className="font-mono text-[15px] font-semibold">{formatCode(i.code)}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-muted">
                  {i.max_uses > 1 ? `Room · ${i.uses} of ${i.max_uses} joined` : "One computer"} · {timeLeft(i.expires_at, now)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    shownRef.current = i.code;
                    setShownCode(i.code);
                    setJoined([]);
                  }}
                  className={button("outline", "sm", "h-8")}
                >
                  Show lines
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
