"use client";

import { use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, LoaderCircle, Maximize2, Minimize2, Plus, Users } from "lucide-react";
import clsx from "clsx";
import { getSupabase } from "@/lib/supabase-browser";
import { useRequiredSession } from "../_lib/use-session";
import { isOpenInvite, useBridgeData, type RequestChange } from "../_lib/use-bridge-data";
import { useNow } from "../_lib/use-now";
import {
  approvalLabel,
  between,
  clockTime,
  formatCode,
  formatDuration,
  installLines,
  isGoodResult,
  isOnline,
  KIND_LABEL,
  median,
  ms,
  platformLabel,
  possessive,
  shortResult,
  summarize,
} from "../_lib/format";
import type { BridgeRequest, ScreenResult } from "../_lib/types";
import { Mark } from "../_components/logo";
import { button } from "../_components/ui";
import { computeGeo, type Geo, type Pt } from "./geometry";
import { Packet, type PacketSpec, type Tone } from "./packet";
import { Tile, type TileFlash } from "./tile";

const MAX_LABELS = 5;

function cut(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// The stage mounts only after data loads, so the observer starts from a callback ref.
function useStageSize() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return { ref: setEl, size };
}

function StatusWord({ r }: { r: BridgeRequest }) {
  const map: Record<string, string> = {
    waiting: "text-glow",
    running: "text-snow",
    done: "text-mint",
    failed: "text-coral",
    denied: "text-coral",
    expired: "text-fog",
  };
  const text =
    r.status === "done"
      ? shortResult(r)
      : r.status === "running"
        ? "Running"
        : r.status === "waiting"
          ? "Waiting"
          : r.status === "denied"
            ? "Denied"
            : r.status === "failed"
              ? "Failed"
              : "Expired";
  return <span className={clsx("shrink-0 font-semibold", map[r.status])}>{text}</span>;
}

export function LiveSkeleton() {
  return (
    <div className="on-dark flex h-dvh flex-col items-center justify-center bg-night text-fog" aria-busy="true">
      <Mark className="size-12" tone="light" />
      <p className="mt-4 text-lg">Opening the live view</p>
    </div>
  );
}

export function LiveView() {
  use(browser("The live view reads your sign-in from this browser."));
  const session = useRequiredSession();
  const uid = session?.user.id ?? null;
  const data = useBridgeData(uid, { limit: 500, sinceHours: 24 });
  const reduced = useReducedMotion();
  const now = useNow(1000);
  const { ref: stageRef, size } = useStageSize();

  const [packets, setPackets] = useState<PacketSpec[]>([]);
  const [inFlight, setInFlight] = useState<Set<string>>(() => new Set());
  const [flashes, setFlashes] = useState<Record<string, TileFlash>>({});
  const [pulse, setPulse] = useState({ send: 0, receive: 0 });
  const [burst, setBurst] = useState<{ text: string; key: number } | null>(null);
  const [full, setFull] = useState(false);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  // Computers in a stable order: the order they joined.
  const computers = useMemo(
    () =>
      [...data.computers].sort(
        (a, b) => (ms(a.created_at) ?? 0) - (ms(b.created_at) ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      ),
    [data.computers],
  );
  const geo = useMemo(() => computeGeo(size.w, size.h, computers.length), [size.w, size.h, computers.length]);

  // Refs read by the Realtime handler, which runs outside render.
  const geoRef = useRef<Geo | null>(null);
  const indexRef = useRef(new Map<string, number>());
  const reducedRef = useRef(false);
  const landAt = useRef(new Map<string, number>());
  const labelled = useRef(new Set<string>());
  const answerBurst = useRef(new Map<string, { t: number; count: number }>());
  const burstRef = useRef<{ key: string; t: number; count: number; id: number } | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    geoRef.current = geo;
    indexRef.current = new Map(computers.map((c, i) => [c.id, i]));
    reducedRef.current = Boolean(reduced);
  }, [geo, computers, reduced]);

  useEffect(() => {
    const t = timers.current;
    return () => {
      t.forEach(clearTimeout);
      t.clear();
    };
  }, []);

  const later = useCallback((fn: () => void, msDelay: number) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, msDelay);
    timers.current.add(id);
  }, []);

  const flash = useCallback(
    (computerId: string, tone: Tone, label: string, delayMs: number) => {
      later(() => {
        const key = Date.now() + Math.random();
        setFlashes((f) => ({ ...f, [computerId]: { tone, label, key } }));
        later(() => {
          setFlashes((f) => {
            if (f[computerId]?.key !== key) return f;
            const copy = { ...f };
            delete copy[computerId];
            return copy;
          });
        }, 3200);
      }, delayMs);
    },
    [later],
  );

  const onPacketDone = useCallback((key: string) => {
    labelled.current.delete(key);
    setPackets((list) => list.filter((p) => p.key !== key));
    const [requestId, dir] = key.split(":");
    if (dir === "out") {
      setInFlight((s) => {
        if (!s.has(requestId)) return s;
        const copy = new Set(s);
        copy.delete(requestId);
        return copy;
      });
    } else {
      setPulse((p) => ({ ...p, receive: p.receive + 1 }));
    }
  }, []);

  const handleChange = useCallback(
    ({ prev, next, source }: RequestChange) => {
      const g = geoRef.current;
      const idx = indexRef.current.get(next.computer_id);
      const rect = g && idx !== undefined ? g.tiles[idx] : undefined;
      const tilePt: Pt | null = rect ? { x: rect.x + 4, y: rect.y + rect.h / 2 } : null;
      const t0 = Date.now();
      const fast = reducedRef.current;

      const spawn = (spec: Omit<PacketSpec, "label"> & { label: string | null }) => {
        let label = spec.label;
        // Red answers always keep their label; the rest share a small budget.
        if (label && spec.tone !== "bad" && labelled.current.size >= MAX_LABELS) label = null;
        if (label) labelled.current.add(spec.key);
        setPackets((list) => (list.some((p) => p.key === spec.key) ? list : [...list, { ...spec, label }]));
      };

      // A new request: send a packet from the AI to that computer.
      if (!prev && (source === "insert" || source === "refetch")) {
        const created = ms(next.created_at) ?? t0;
        if (t0 - created > 60_000 || !g || !tilePt) return;
        const key = `${next.kind}|${JSON.stringify(next.input)}|${next.reason}`;
        const b = burstRef.current;
        let delay = 0;
        let label: string | null = cut(summarize(next).text, 34);
        if (b && b.key === key && t0 - b.t < 900) {
          b.count += 1;
          b.t = t0;
          delay = Math.min(b.count * 0.045, 1.4);
          label = null;
          setBurst({ text: `${KIND_LABEL[next.kind]} to ${b.count + 1} computers`, key: b.id });
        } else {
          burstRef.current = { key, t: t0, count: 0, id: t0 };
        }
        const duration = fast ? 0.01 : 1.1;
        landAt.current.set(next.id, t0 + (delay + duration) * 1000);
        setInFlight((s) => new Set(s).add(next.id));
        spawn({
          key: `${next.id}:out`,
          requestId: next.id,
          dir: "out",
          from: g.anchor,
          to: tilePt,
          label,
          tone: "out",
          delay: fast ? 0 : delay,
          duration,
        });
        setPulse((p) => ({ ...p, send: p.send + 1 }));
        if (next.status === "waiting") return;
      }

      const before = prev?.status ?? "waiting";
      if (before === next.status) return;
      const wait = Math.max(0, (landAt.current.get(next.id) ?? 0) - t0);
      const back = (tone: Tone, label: string) => {
        if (!g || !tilePt) return;
        // Many answers with the same label (a room sending screenshots back) fly as a
        // cascade with one label, so the labels never pile up on top of each other.
        const same = answerBurst.current.get(label);
        let stagger = 0;
        let shown: string | null = cut(label, 30);
        if (same && t0 - same.t < 1200) {
          same.count += 1;
          same.t = t0;
          stagger = Math.min(same.count * 0.07, 1.2);
          shown = null;
        } else {
          answerBurst.current.set(label, { t: t0, count: 0 });
        }
        spawn({
          key: `${next.id}:back:${next.status}`,
          requestId: next.id,
          dir: "back",
          from: tilePt,
          to: g.anchor,
          label: shown,
          tone,
          delay: fast ? 0 : wait / 1000 + 0.08 + stagger,
          duration: fast ? 0.01 : 0.95,
        });
      };

      switch (next.status) {
        case "running":
          flash(next.computer_id, "ok", approvalLabel(next.approval) || "Allowed", wait);
          break;
        case "done": {
          const good = isGoodResult(next);
          const label = shortResult(next);
          flash(next.computer_id, good ? "ok" : "bad", label, wait);
          back(good ? "ok" : "bad", label);
          break;
        }
        case "failed":
          flash(next.computer_id, "bad", "Failed", wait);
          back("bad", "Failed");
          break;
        case "denied":
          flash(next.computer_id, "bad", "Denied", wait);
          back("bad", "Denied");
          break;
        case "expired":
          flash(next.computer_id, "muted", "Expired", wait);
          break;
      }
    },
    [flash],
  );

  const { onRequestChange, onComputerJoined, refreshInvites } = data;
  useEffect(() => onRequestChange(handleChange), [onRequestChange, handleChange]);

  // New computers get a "Joined" flash as they land on the screen.
  useEffect(() => onComputerJoined((c) => flash(c.id, "ok", "Joined", 350)), [onComputerJoined, flash]);

  // The burst caption fades after a few seconds.
  useEffect(() => {
    if (!burst) return;
    const t = setTimeout(() => setBurst((b) => (b && b.key === burst.key ? null : b)), 4000);
    return () => clearTimeout(t);
  }, [burst]);

  useEffect(() => {
    const onFs = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Some browsers refuse full screen inside frames; the page still works.
    }
  }

  async function openRoom() {
    setOpening(true);
    setOpenError(null);
    const { error } = await getSupabase().rpc("create_room_code", { max_uses: 50, hours: 4 });
    setOpening(false);
    if (error) {
      setOpenError("Could not open a room code.");
      return;
    }
    await refreshInvites();
  }

  if (!session || !uid || !data.loaded) return <LiveSkeleton />;

  const ownerName = data.owner?.name ?? "Your";
  const requests = data.requests;

  // Per computer: what is waiting, what runs, and the newest screenshot.
  type TileState = { waiting: number; running: BridgeRequest | null; latest: BridgeRequest | null; shot: string | null };
  const states = new Map<string, TileState>();
  for (const c of computers) states.set(c.id, { waiting: 0, running: null, latest: null, shot: null });
  for (const r of requests) {
    const s = states.get(r.computer_id);
    if (!s) continue;
    const pending = inFlight.has(r.id);
    if (r.status === "waiting" && !pending) {
      s.waiting += 1;
      if (!s.latest) s.latest = r;
    } else if (r.status === "running" && !pending) {
      if (!s.running) s.running = r;
      if (!s.latest) s.latest = r;
    }
    if (!s.shot && r.kind === "screen" && r.status === "done") {
      const res = (r.result ?? {}) as ScreenResult;
      if (res.storage_path && !res.file_deleted) s.shot = res.storage_path;
    }
  }

  // Counters from real rows of the last 24 hours.
  const dayAgo = now - 24 * 3600_000;
  const day = requests.filter((r) => (ms(r.created_at) ?? 0) >= dayAgo);
  const allowed = day.filter((r) => r.approval === "once" || r.approval === "always" || r.approval === "auto").length;
  const denied = day.filter((r) => r.status === "denied" || r.approval === "denied").length;
  const answerTimes = day
    .filter((r) => r.approval === "once" || r.approval === "always" || r.approval === "denied")
    .map((r) => between(r.created_at, r.decided_at))
    .filter((v): v is number => v !== null && v >= 0);
  const med = median(answerTimes);

  const onlineCount = computers.filter((c) => isOnline(c, now)).length;
  const room = data.invites
    .filter((i) => i.max_uses > 1 && isOpenInvite(i, now))
    .sort((a, b) => (ms(b.created_at) ?? 0) - (ms(a.created_at) ?? 0))[0];
  const origin = window.location.origin;
  const lines = room ? installLines(origin, room.code) : null;
  const recent = requests.slice(0, geo.latest);
  const byId = new Map(computers.map((c) => [c.id, c]));

  return (
    <div className="on-dark flex h-dvh flex-col overflow-hidden bg-night text-snow">
      <h1 className="sr-only">Bridge live view</h1>

      {/* Header */}
      <header className="flex h-[clamp(64px,7.5vh,84px)] shrink-0 items-center gap-5 border-b border-night-line px-[clamp(16px,2vw,36px)]">
        <span className="flex items-center gap-3">
          <Mark className="size-[clamp(28px,2.4vw,40px)]" tone="light" />
          <span className="font-display text-[clamp(20px,1.7vw,30px)] leading-none">Bridge</span>
        </span>
        <span
          className={clsx(
            "inline-flex items-center gap-2 rounded-full px-3 py-1 text-[clamp(12px,0.95vw,16px)] font-semibold",
            data.connection === "live" ? "bg-mint/15 text-mint" : "bg-night-3 text-fog",
          )}
        >
          <span
            className={clsx("size-2 rounded-full", data.connection === "live" ? "bg-mint motion-safe:animate-breathe" : "bg-fog")}
            aria-hidden
          />
          {data.connection === "live" ? "Live" : data.connection === "connecting" ? "Connecting" : "Reconnecting"}
        </span>
        <span className="hidden text-[clamp(14px,1.1vw,20px)] text-fog md:inline">
          {computers.length} {computers.length === 1 ? "computer" : "computers"} · {onlineCount} online
        </span>

        <dl className="ml-auto hidden items-center gap-[clamp(16px,2.2vw,44px)] lg:flex" aria-label="Last 24 hours">
          {[
            ["Requests", String(day.length)],
            ["Allowed", String(allowed)],
            ["Denied", String(denied)],
            ["Median answer", med === null ? "None yet" : formatDuration(med)],
          ].map(([label, value]) => (
            <div key={label} className="text-right">
              <dt className="label-caps text-[clamp(10px,0.75vw,13px)] text-fog">{label}</dt>
              <dd
                className={clsx(
                  "font-display leading-none tabular-nums",
                  value === "None yet" ? "text-[clamp(14px,1.1vw,20px)] text-fog" : "text-[clamp(20px,1.9vw,34px)]",
                )}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="ml-auto flex items-center gap-2 lg:ml-6">
          {!room ? (
            <button type="button" onClick={openRoom} disabled={opening} className={button("nightOutline", "sm")}>
              {opening ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
              Open a room code
            </button>
          ) : null}
          <button
            type="button"
            onClick={toggleFullscreen}
            className={button("nightOutline", "sm")}
            aria-label={full ? "Exit full screen" : "Full screen"}
          >
            {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
            <span className="hidden xl:inline">{full ? "Exit full screen" : "Full screen"}</span>
          </button>
          {!full ? (
            <Link href="/dashboard" className={button("nightOutline", "sm")} aria-label="Back to the dashboard">
              <ArrowLeft className="size-4" aria-hidden />
              <span className="hidden xl:inline">Dashboard</span>
            </Link>
          ) : null}
        </div>
      </header>
      {openError ? (
        <p role="alert" className="bg-coral/15 px-6 py-2 text-sm text-coral">
          {openError}
        </p>
      ) : null}

      {/* Stage */}
      <div ref={stageRef} className="relative min-h-0 flex-1">
        {size.w > 0 ? (
          <>
            {/* The AI */}
            {!geo.narrow ? (
              <div
                className="absolute flex flex-col items-center text-center"
                style={{ left: 0, width: geo.L, top: geo.ai.y - geo.aiD / 2 }}
              >
                <div className="relative" style={{ width: geo.aiD, height: geo.aiD }}>
                  <AnimatePresence>
                    <motion.span
                      key={`s${pulse.send}`}
                      className="absolute inset-0 rounded-full border-2 border-glow"
                      initial={{ scale: 1, opacity: pulse.send ? 0.7 : 0 }}
                      animate={{ scale: 1.9, opacity: 0 }}
                      transition={{ duration: 1.1, ease: "easeOut" }}
                    />
                    <motion.span
                      key={`r${pulse.receive}`}
                      className="absolute inset-0 rounded-full border-2 border-mint"
                      initial={{ scale: 1.5, opacity: pulse.receive ? 0.7 : 0 }}
                      animate={{ scale: 1, opacity: 0 }}
                      transition={{ duration: 0.8, ease: "easeOut" }}
                    />
                  </AnimatePresence>
                  <div className="absolute inset-0 rounded-full border border-night-line bg-night-2" />
                  <div className="absolute inset-[14%] rounded-full border border-night-line" />
                  <div className="absolute inset-[27%] rounded-full bg-[radial-gradient(circle_at_35%_30%,#ff8a5c,#ff4f12_45%,#a8330a)] shadow-[0_0_60px_10px_rgba(255,90,31,0.35)]" />
                </div>
                <p className="mt-5 font-display text-[clamp(22px,2vw,36px)] leading-tight">{possessive(ownerName)} AI</p>
                <p className="mt-1 text-[clamp(13px,1vw,18px)] text-fog">Asks through Bridge, over MCP</p>
                <div className="mt-3 h-8">
                  <AnimatePresence>
                    {burst ? (
                      <motion.p
                        key={burst.key}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="rounded-full bg-glow/15 px-3 py-1 text-[clamp(13px,1vw,18px)] font-semibold text-glow"
                      >
                        {burst.text}
                      </motion.p>
                    ) : null}
                  </AnimatePresence>
                </div>
              </div>
            ) : null}

            {/* Recent requests under the AI */}
            {!geo.narrow && recent.length ? (
              <div className="absolute bottom-[clamp(12px,2vh,28px)] left-[clamp(16px,1.6vw,32px)]" style={{ width: geo.L - 32 }}>
                <p className="label-caps text-[clamp(10px,0.75vw,13px)] text-fog">Latest</p>
                <ul className="mt-2 space-y-2" aria-live="polite">
                  {recent.map((r) => (
                    <li key={r.id} className="text-[clamp(12px,0.95vw,17px)] leading-snug">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="truncate font-semibold">{byId.get(r.computer_id)?.name ?? "Computer"}</span>
                        <StatusWord r={r} />
                      </div>
                      <div className="flex items-baseline justify-between gap-3 text-fog">
                        <span className="truncate font-mono text-[0.92em]">{cut(summarize(r).text, 40)}</span>
                        <span className="shrink-0 font-mono text-[0.85em]">{clockTime(r.created_at)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Computers */}
            <AnimatePresence>
              {computers.map((c, i) => {
                const rect = geo.tiles[i];
                if (!rect) return null;
                const s = states.get(c.id);
                const active = s?.running ?? s?.latest ?? null;
                const progress = s?.running?.progress.length ? s.running.progress[s.running.progress.length - 1] : null;
                return (
                  <Tile
                    key={c.id}
                    id={c.id}
                    name={c.name}
                    person={c.person}
                    platform={platformLabel(c.platform)}
                    online={isOnline(c, now)}
                    rect={rect}
                    waiting={s?.waiting ?? 0}
                    running={Boolean(s?.running)}
                    activity={active ? cut(summarize(active).text, 60) : null}
                    progress={progress ? cut(progress, 60) : null}
                    flash={flashes[c.id] ?? null}
                    shot={s?.shot ?? null}
                  />
                );
              })}
            </AnimatePresence>

            {computers.length === 0 ? (
              <div
                className="absolute flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-night-line text-center"
                style={{
                  left: geo.narrow ? 16 : geo.L + 48,
                  right: 24,
                  top: 24,
                  bottom: 24,
                }}
              >
                <p className="font-display text-[clamp(24px,2.4vw,44px)]">No computers yet</p>
                <p className="mt-3 max-w-xl text-[clamp(15px,1.2vw,22px)] text-fog">
                  {room
                    ? "Paste the line below into Terminal to join. Computers show up here as they join."
                    : "Open a room code, or add a computer from the dashboard. They show up here as they join."}
                </p>
              </div>
            ) : null}

            {/* Packets in flight */}
            <div className="pointer-events-none absolute inset-0 z-10">
              {packets.map((p) => (
                <Packet key={p.key} p={p} onDone={onPacketDone} />
              ))}
            </div>
          </>
        ) : null}
      </div>

      {/* Room code */}
      <AnimatePresence>
        {room && lines ? (
          <motion.section
            key={room.code}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            aria-label="Join this room"
            className="grid shrink-0 grid-cols-[1fr_auto] items-center gap-x-[clamp(16px,2.6vw,48px)] gap-y-2 border-t border-night-line bg-night-2 px-[clamp(16px,2vw,36px)] py-[clamp(10px,1.6vh,22px)] lg:grid-cols-[auto_minmax(0,1fr)_auto]"
          >
            <div className="col-start-1 row-start-1">
              <p className="label-caps text-[clamp(10px,0.8vw,14px)] text-glow">Join this room</p>
              <p className="font-display text-[clamp(30px,3.6vw,64px)] leading-none tracking-wide">{formatCode(room.code)}</p>
            </div>
            <div className="col-span-2 row-start-2 min-w-0 lg:col-span-1 lg:col-start-2 lg:row-start-1">
              <p className="text-[clamp(12px,0.9vw,16px)] text-fog">On a Mac or Linux, paste this into Terminal:</p>
              <p className="mt-1 font-mono text-[clamp(14px,1.25vw,26px)] leading-snug font-semibold [overflow-wrap:anywhere] text-snow">
                {lines.unix}
              </p>
              <p className="mt-1.5 truncate text-[clamp(12px,0.95vw,17px)] text-fog">
                Windows, or not sure? Open{" "}
                <span className="font-mono font-semibold text-snow">
                  {window.location.host}/j/{formatCode(room.code)}
                </span>
              </p>
            </div>
            <div className="col-start-2 row-start-1 text-right lg:col-start-3">
              <p className="flex items-center justify-end gap-2 font-display text-[clamp(30px,3.6vw,64px)] leading-none tabular-nums">
                <Users className="size-[0.6em] text-glow" aria-hidden />
                <motion.span key={room.uses} initial={{ scale: 1.35, color: "#46d98f" }} animate={{ scale: 1, color: "#f4f2ed" }} transition={{ duration: 0.6 }}>
                  {room.uses}
                </motion.span>
              </p>
              <p className="mt-1 text-[clamp(12px,0.95vw,17px)] text-fog">joined, up to {room.max_uses}</p>
            </div>
          </motion.section>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
