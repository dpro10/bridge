"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { animate } from "motion/react";
import clsx from "clsx";
import { curve, pathD, pointAt, type Pt } from "./geometry";

export type Tone = "out" | "ok" | "bad" | "muted";

export type PacketSpec = {
  key: string;
  requestId: string;
  dir: "out" | "back";
  from: Pt;
  to: Pt;
  label: string | null;
  tone: Tone;
  delay: number; // seconds
  duration: number; // seconds
};

export const TONE_COLOR: Record<Tone, string> = {
  out: "#ff5a1f",
  ok: "#46d98f",
  bad: "#ff6b6b",
  muted: "#a5a198",
};

const PILL: Record<Tone, string> = {
  out: "bg-glow text-night",
  ok: "bg-mint text-night",
  bad: "bg-coral text-night",
  muted: "bg-fog text-night",
};

const TRAIL = 0.24; // share of the path the glowing tail covers

// One request (or answer) flying along a curve. The position is written straight to the
// DOM on each frame, so dozens can fly at once without re-rendering React.
export const Packet = memo(function Packet({ p, onDone }: { p: PacketSpec; onDone: (key: string) => void }) {
  const head = useRef<HTMLDivElement>(null);
  const trail = useRef<SVGPathElement>(null);
  const halo = useRef<SVGPathElement>(null);
  const cv = useMemo(() => curve(p.from, p.to), [p.from, p.to]);

  useEffect(() => {
    const controls = animate(0, 1, {
      duration: p.duration,
      delay: p.delay,
      ease: [0.55, 0, 0.2, 1],
      onUpdate: (t: number) => {
        const pt = pointAt(cv, t);
        const fade = t > 0.9 ? Math.max(0, (1 - t) / 0.1) : Math.min(1, t / 0.04);
        const el = head.current;
        if (el) {
          el.style.transform = `translate3d(${pt.x}px, ${pt.y}px, 0)`;
          el.style.opacity = String(fade);
        }
        const off = String(TRAIL - t);
        if (trail.current) {
          trail.current.setAttribute("stroke-dashoffset", off);
          trail.current.style.opacity = String(fade);
        }
        if (halo.current) {
          halo.current.setAttribute("stroke-dashoffset", off);
          halo.current.style.opacity = String(fade * 0.35);
        }
      },
      onComplete: () => onDone(p.key),
    });
    return () => controls.stop();
  }, [cv, onDone, p.delay, p.duration, p.key]);

  const d = pathD(cv);
  const color = TONE_COLOR[p.tone];
  return (
    <>
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
        <path
          ref={halo}
          d={d}
          pathLength={1}
          fill="none"
          stroke={color}
          strokeWidth={12}
          strokeLinecap="round"
          strokeDasharray={`${TRAIL} 2`}
          strokeDashoffset={TRAIL}
          style={{ opacity: 0 }}
        />
        <path
          ref={trail}
          d={d}
          pathLength={1}
          fill="none"
          stroke={color}
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray={`${TRAIL} 2`}
          strokeDashoffset={TRAIL}
          style={{ opacity: 0 }}
        />
      </svg>
      <div
        ref={head}
        className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
        style={{ opacity: 0, transform: `translate3d(${p.from.x}px, ${p.from.y}px, 0)` }}
        aria-hidden
      >
        <span
          className="absolute -top-2 -left-2 size-4 rounded-full"
          style={{ background: color, boxShadow: `0 0 22px 8px ${color}55` }}
        />
        {p.label ? (
          <span
            className={clsx(
              "absolute bottom-4 left-3 max-w-[340px] truncate rounded-full px-3.5 py-1.5 font-mono text-[clamp(13px,1.05vw,18px)] font-semibold whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.45)]",
              PILL[p.tone],
            )}
          >
            {p.label}
          </span>
        ) : null}
      </div>
    </>
  );
});
