"use client";

import { memo } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Laptop, LoaderCircle } from "lucide-react";
import clsx from "clsx";
import { useSignedUrl } from "../_lib/signed-url";
import type { Rect } from "./geometry";
import { TONE_COLOR, type Tone } from "./packet";

export type TileFlash = { tone: Tone; label: string; key: number };

type Props = {
  id: string;
  name: string;
  person: string | null;
  platform: string;
  online: boolean;
  rect: Rect;
  waiting: number;
  running: boolean;
  activity: string | null; // the command, path or job being asked about
  progress: string | null; // the newest live line while running
  flash: TileFlash | null;
  shot: string | null; // storage path of the newest screenshot
};

function clamp(min: number, v: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function Shot({ path, name }: { path: string; name: string }) {
  const { url } = useSignedUrl(path);
  return (
    <AnimatePresence>
      {url ? (
        <motion.img
          key={url}
          src={url}
          alt={`Latest screenshot of ${name}`}
          initial={{ opacity: 0, scale: 1.04 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
          className="absolute inset-0 size-full object-cover"
        />
      ) : null}
    </AnimatePresence>
  );
}

export const Tile = memo(function Tile(p: Props) {
  const { rect } = p;
  const nameSize = clamp(13, rect.w * 0.064, 32);
  const metaSize = clamp(11, rect.w * 0.042, 19);
  const pillSize = clamp(11, rect.w * 0.04, 17);
  const roomy = rect.w >= 240;
  const waiting = p.waiting > 0 && !p.running;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.8, x: rect.x, y: rect.y, width: rect.w, height: rect.h }}
      animate={{ opacity: 1, scale: 1, x: rect.x, y: rect.y, width: rect.w, height: rect.h }}
      exit={{ opacity: 0, scale: 0.85 }}
      transition={{ type: "spring", stiffness: 220, damping: 28 }}
      className="absolute top-0 left-0"
    >
      <div
        className={clsx(
          "relative size-full overflow-hidden rounded-[clamp(10px,1vw,18px)] border bg-night-2 transition-[border-color,box-shadow] duration-500",
          waiting
            ? "border-glow shadow-[0_0_0_1px_#ff5a1f,0_0_40px_6px_rgba(255,90,31,0.28)]"
            : p.running
              ? "border-snow/60"
              : "border-night-line",
        )}
      >
        {p.shot ? (
          <Shot path={p.shot} name={p.name} />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center [background-image:radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:16px_16px]">
            <Laptop className="text-night-line" style={{ width: rect.w * 0.22, height: rect.w * 0.22 }} aria-hidden />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-night via-night/55 to-transparent" />

        {waiting ? (
          <span className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-glow motion-safe:animate-breathe" />
        ) : null}

        <AnimatePresence>
          {p.flash ? (
            <motion.span
              key={p.flash.key}
              className="pointer-events-none absolute inset-0 rounded-[inherit] border-[3px]"
              style={{ borderColor: TONE_COLOR[p.flash.tone], background: `${TONE_COLOR[p.flash.tone]}22` }}
              initial={{ opacity: 0 }}
              animate={{ opacity: [0, 1, 1, 0] }}
              transition={{ duration: 2.6, times: [0, 0.12, 0.7, 1] }}
            />
          ) : null}
        </AnimatePresence>

        {/* top row: online dot and state */}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-[clamp(8px,0.9vw,16px)]">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-night/70 px-2 py-0.5 backdrop-blur" style={{ fontSize: Math.max(11, metaSize * 0.85) }}>
            <span
              className={clsx("size-2 rounded-full", p.online ? "bg-mint shadow-[0_0_10px_2px_rgba(70,217,143,0.6)]" : "bg-fog/60")}
              aria-hidden
            />
            {roomy ? <span className={p.online ? "text-snow" : "text-fog"}>{p.online ? "Online" : "Offline"}</span> : null}
          </span>
          <AnimatePresence mode="popLayout">
            {p.flash ? (
              <motion.span
                key={`f${p.flash.key}`}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="max-w-[70%] truncate rounded-full px-2.5 py-1 font-semibold text-night"
                style={{ fontSize: pillSize, background: TONE_COLOR[p.flash.tone] }}
              >
                {p.flash.label}
              </motion.span>
            ) : waiting ? (
              <motion.span
                key="waiting"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="inline-flex max-w-[70%] items-center gap-1.5 truncate rounded-full bg-glow px-2.5 py-1 font-semibold text-night"
                style={{ fontSize: pillSize }}
              >
                <span className="size-2 shrink-0 rounded-full bg-night motion-safe:animate-breathe" aria-hidden />
                {roomy ? "Waiting for approval" : "Waiting"}
                {p.waiting > 1 ? ` (${p.waiting})` : ""}
              </motion.span>
            ) : p.running ? (
              <motion.span
                key="running"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="inline-flex items-center gap-1.5 rounded-full bg-snow px-2.5 py-1 font-semibold text-night"
                style={{ fontSize: pillSize }}
              >
                <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden />
                Running
              </motion.span>
            ) : null}
          </AnimatePresence>
        </div>

        {/* bottom: name, person, what is happening */}
        <div className="absolute inset-x-0 bottom-0 p-[clamp(8px,0.9vw,16px)]">
          {(waiting || p.running) && p.activity && rect.h >= 120 ? (
            <p
              className="mb-1.5 truncate font-mono text-snow/90"
              style={{ fontSize: metaSize * 0.92 }}
              title={p.activity}
            >
              {p.running && p.progress ? p.progress : p.activity}
            </p>
          ) : null}
          <p className="truncate leading-tight font-bold tracking-tight text-snow" style={{ fontSize: nameSize }}>
            {p.name}
          </p>
          {rect.h >= 90 ? (
            <p className="truncate text-fog" style={{ fontSize: metaSize }}>
              {[p.person, p.platform].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
      </div>
    </motion.div>
  );
});
