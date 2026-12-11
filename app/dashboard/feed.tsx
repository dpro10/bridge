"use client";

import { memo, useState } from "react";
import { Ban, ChevronDown, CircleAlert, Clock3, ImageOff, Inbox } from "lucide-react";
import clsx from "clsx";
import {
  approvalLabel,
  between,
  formatDuration,
  isGoodResult,
  KIND_LABEL,
  ms,
  personOf,
  shortResult,
  summarize,
} from "../_lib/format";
import type { BridgeRequest, Computer, RunResult, ScreenResult, Status } from "../_lib/types";
import { KindIcon } from "../_components/kind-icon";
import { RequestBody } from "../_components/results";
import { SignedImage } from "../_components/signed-image";
import { PulseDot, StatusChip } from "../_components/status-chip";
import { TimeAgo } from "../_components/time-ago";
import { card } from "../_components/ui";

type Entry = { type: "one"; req: BridgeRequest } | { type: "burst"; key: string; reqs: BridgeRequest[] };

const signature = (r: BridgeRequest) => `${r.kind}|${JSON.stringify(r.input)}|${r.reason}`;

// When the AI asks everyone at once, the rows share kind, input and reason and land
// within moments of each other, one per computer. Show them as one item.
function groupBursts(list: BridgeRequest[]): Entry[] {
  const out: Entry[] = [];
  let i = 0;
  while (i < list.length) {
    const first = list[i];
    const sig = signature(first);
    const t = ms(first.created_at) ?? 0;
    const group = [first];
    const seen = new Set([first.computer_id]);
    let j = i + 1;
    while (j < list.length) {
      const r = list[j];
      if (seen.has(r.computer_id) || Math.abs((ms(r.created_at) ?? 0) - t) > 3000 || signature(r) !== sig) break;
      seen.add(r.computer_id);
      group.push(r);
      j++;
    }
    if (group.length > 1) out.push({ type: "burst", key: `burst-${group[group.length - 1].id}`, reqs: group });
    else out.push({ type: "one", req: first });
    i = j;
  }
  return out;
}

// "error" is a finished command that exited with a code other than 0.
type Bucket = Status | "error";
const COUNT_ORDER: Bucket[] = ["waiting", "running", "done", "error", "failed", "denied", "expired"];
const COUNT_WORD: Record<Bucket, string> = {
  waiting: "waiting",
  running: "running",
  done: "done",
  error: "with an error",
  failed: "failed",
  denied: "denied",
  expired: "expired",
};

function bucketOf(r: BridgeRequest): Bucket {
  return r.status === "done" && !isGoodResult(r) ? "error" : r.status;
}

// Problems first, then what is still open, then the rest.
const RANK: Record<Bucket, number> = { denied: 0, failed: 1, error: 2, waiting: 3, running: 4, expired: 5, done: 6 };

function BurstCounts({ reqs }: { reqs: BridgeRequest[] }) {
  const counts = new Map<Bucket, number>();
  for (const r of reqs) counts.set(bucketOf(r), (counts.get(bucketOf(r)) ?? 0) + 1);
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-semibold">
      {COUNT_ORDER.filter((s) => counts.get(s)).map((s) => (
        <span
          key={s}
          className={clsx(
            "inline-flex items-center gap-1.5",
            s === "waiting" && "text-accent-ink",
            s === "running" && "text-ink",
            s === "done" && "text-ok",
            (s === "failed" || s === "denied" || s === "error") && "text-bad",
            s === "expired" && "text-muted",
          )}
        >
          {s === "waiting" ? <PulseDot /> : <span className="size-2 rounded-full bg-current" aria-hidden />}
          {counts.get(s)} {COUNT_WORD[s]}
        </span>
      ))}
    </p>
  );
}

const FIRST_ROWS = 8;
const FIRST_SHOTS = 9;

function ShotCell({ req, computer }: { req: BridgeRequest; computer: Computer | undefined }) {
  const name = computer?.name ?? "A removed computer";
  const res = (req.result ?? {}) as ScreenResult;
  let body: React.ReactNode;
  if (req.status === "done" && res.storage_path && !res.file_deleted) {
    body = (
      <SignedImage
        path={res.storage_path}
        alt={`Screenshot of ${name}`}
        width={res.width}
        height={res.height}
        imgClassName="object-cover"
      />
    );
  } else {
    const note =
      req.status === "done" && res.file_deleted
        ? { icon: <ImageOff className="size-4" aria-hidden />, text: "Deleted after 24 hours", tone: "text-muted" }
        : req.status === "waiting"
          ? { icon: <PulseDot />, text: `Waiting for ${personOf(computer) ?? "an answer"}`, tone: "text-accent-ink" }
          : req.status === "running"
            ? { icon: <Clock3 className="size-4" aria-hidden />, text: "Taking it now", tone: "text-ink" }
            : req.status === "denied"
              ? { icon: <Ban className="size-4" aria-hidden />, text: "Denied", tone: "text-bad" }
              : req.status === "failed"
                ? { icon: <CircleAlert className="size-4" aria-hidden />, text: req.error || "Failed", tone: "text-bad" }
                : { icon: <Clock3 className="size-4" aria-hidden />, text: "Expired", tone: "text-muted" };
    body = (
      <div
        className={clsx(
          "flex items-center justify-center gap-2 rounded-xl border border-dashed border-line-2 bg-paper px-3 text-center text-[13px] font-semibold",
          note.tone,
        )}
        style={{ aspectRatio: "16 / 10" }}
      >
        {note.icon}
        <span className="line-clamp-2">{note.text}</span>
      </div>
    );
  }
  return (
    <figure className="min-w-0">
      {body}
      <figcaption className="mt-1.5 truncate text-[13px] font-semibold">{name}</figcaption>
    </figure>
  );
}

function firstLine(text: string | undefined): string | null {
  if (!text) return null;
  const line = text.split("\n").find((l) => l.trim());
  return line ? line.trim() : null;
}

function BurstRow({ req, computer }: { req: BridgeRequest; computer: Computer | undefined }) {
  const name = computer?.name ?? "A removed computer";
  const person = personOf(computer);
  const done = req.status === "done";
  const preview = done && req.kind === "run" ? firstLine((req.result as RunResult | null)?.output) : null;
  return (
    <li className="py-2">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg py-1 [&::-webkit-details-marker]:hidden">
          <span className="w-[38%] min-w-0 shrink-0 truncate text-[14px] font-semibold">{name}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-muted">{preview ?? ""}</span>
          {done || req.status === "failed" ? (
            <span
              className={clsx(
                "shrink-0 font-mono text-[13px] font-semibold",
                isGoodResult(req) ? "text-ok" : "text-bad",
              )}
            >
              {shortResult(req)}
            </span>
          ) : (
            <StatusChip status={req.status} person={person} className="shrink-0" />
          )}
          <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
          <span className="sr-only">Show details</span>
        </summary>
        <div className="mt-2 space-y-2.5 pb-2">
          <Timing req={req} />
          <RequestBody req={req} computerName={name} person={person} home={computer?.home_dir ?? null} />
        </div>
      </details>
    </li>
  );
}

const BurstItem = memo(function BurstItem({
  reqs,
  byId,
}: {
  reqs: BridgeRequest[];
  byId: Map<string, Computer>;
}) {
  const [all, setAll] = useState(false);
  const first = reqs[0];
  const summary = summarize(first);
  const nameOf = (r: BridgeRequest) => byId.get(r.computer_id)?.name ?? "";
  const rows = [...reqs].sort((a, b) => RANK[bucketOf(a)] - RANK[bucketOf(b)] || nameOf(a).localeCompare(nameOf(b)));
  const waiting = reqs.some((r) => r.status === "waiting");
  const limit = first.kind === "screen" ? FIRST_SHOTS : FIRST_ROWS;
  const visible = all ? rows : rows.slice(0, limit);
  return (
    <li className="py-5 first:pt-0 last:pb-0">
      <article className="flex gap-3.5" aria-label={`${KIND_LABEL[first.kind]} on ${reqs.length} computers`}>
        <span
          className={clsx(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            waiting ? "bg-accent text-ink" : "bg-paper-2 text-ink",
          )}
        >
          <KindIcon kind={first.kind} className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="text-[13px] text-muted">
              <span className="font-semibold text-ink-2">{KIND_LABEL[first.kind]}</span> on{" "}
              <span className="font-semibold text-ink">{reqs.length} computers at once</span> ·{" "}
              <TimeAgo ts={first.created_at} />
            </p>
            <p
              className={clsx(
                "mt-1 [overflow-wrap:anywhere]",
                summary.mono ? "font-mono text-[15px] font-semibold" : "text-[16px] font-semibold",
              )}
            >
              {summary.text}
            </p>
            {first.reason ? <p className="mt-1 text-sm leading-snug text-muted">&ldquo;{first.reason}&rdquo;</p> : null}
          </div>
          <BurstCounts reqs={reqs} />
          {first.kind === "screen" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {visible.map((r) => (
                <ShotCell key={r.id} req={r} computer={byId.get(r.computer_id)} />
              ))}
            </div>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line px-3">
              {visible.map((r) => (
                <BurstRow key={r.id} req={r} computer={byId.get(r.computer_id)} />
              ))}
            </ul>
          )}
          {rows.length > limit ? (
            <button
              type="button"
              onClick={() => setAll((v) => !v)}
              aria-expanded={all}
              className="text-sm font-semibold text-accent-ink underline decoration-2 underline-offset-4 hover:text-ink"
            >
              {all ? "Show fewer" : `Show all ${rows.length}`}
            </button>
          ) : null}
        </div>
      </article>
    </li>
  );
});

function Timing({ req }: { req: BridgeRequest }) {
  const parts: string[] = [];
  const label = approvalLabel(req.approval);
  if (label) parts.push(label);
  const decided = between(req.created_at, req.decided_at);
  if (decided !== null && req.approval && req.approval !== "auto") parts.push(`answered in ${formatDuration(decided)}`);
  const total = between(req.created_at, req.finished_at);
  if (total !== null) parts.push(`total ${formatDuration(total)}`);
  if (!parts.length) return null;
  return <p className="text-[13px] font-medium text-ink-2">{parts.join(" · ")}</p>;
}

const FeedItem = memo(function FeedItem({ req, computer }: { req: BridgeRequest; computer: Computer | undefined }) {
  const summary = summarize(req);
  const person = personOf(computer);
  const computerName = computer?.name ?? "A removed computer";
  return (
    <li className="py-5 first:pt-0 last:pb-0">
      <article className="flex gap-3.5" aria-label={`${KIND_LABEL[req.kind]} on ${computerName}`}>
        <span
          className={clsx(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            req.status === "waiting" ? "bg-accent text-ink" : "bg-paper-2 text-ink",
          )}
        >
          <KindIcon kind={req.kind} className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-muted">
                <span className="font-semibold text-ink-2">{KIND_LABEL[req.kind]}</span> on{" "}
                <span className="font-semibold text-ink">{computerName}</span> · <TimeAgo ts={req.created_at} />
              </p>
              <p
                className={clsx(
                  "mt-1 [overflow-wrap:anywhere]",
                  summary.mono ? "font-mono text-[15px] font-semibold" : "text-[16px] font-semibold",
                )}
              >
                {summary.text}
              </p>
              {req.reason ? <p className="mt-1 text-sm leading-snug text-muted">&ldquo;{req.reason}&rdquo;</p> : null}
            </div>
            <StatusChip status={req.status} person={person} />
          </div>
          <Timing req={req} />
          <RequestBody req={req} computerName={computerName} person={person} home={computer?.home_dir ?? null} />
        </div>
      </article>
    </li>
  );
});

export function Feed({
  requests,
  computers,
  connection,
}: {
  requests: BridgeRequest[];
  computers: Computer[];
  connection: "connecting" | "live" | "retrying";
}) {
  const byId = new Map(computers.map((c) => [c.id, c]));
  const shown = requests.slice(0, 50);
  const entries = groupBursts(shown);
  return (
    <section aria-labelledby="feed-title" className={clsx(card, "p-5 sm:p-6")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 id="feed-title" className="text-xl font-bold tracking-tight">
            Live feed
          </h2>
          <span
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
              connection === "live" ? "bg-ok-soft text-ok" : "bg-paper-2 text-muted",
            )}
          >
            <span
              className={clsx(
                "size-1.5 rounded-full",
                connection === "live" ? "bg-[#1f9d55] motion-safe:animate-breathe" : "bg-line-2",
              )}
              aria-hidden
            />
            {connection === "live" ? "Live" : connection === "connecting" ? "Connecting" : "Reconnecting"}
          </span>
        </div>
        <p className="text-[13px] text-muted">The last 50 requests, newest first</p>
      </div>

      {shown.length ? (
        <ul className="mt-6 divide-y divide-line" aria-live="polite" aria-relevant="additions">
          {entries.map((e) =>
            e.type === "one" ? (
              <FeedItem key={e.req.id} req={e.req} computer={byId.get(e.req.computer_id)} />
            ) : (
              <BurstItem key={e.key} reqs={e.reqs} byId={byId} />
            ),
          )}
        </ul>
      ) : (
        <div className="mt-6 flex flex-col items-center rounded-2xl border border-dashed border-line-2 px-6 py-12 text-center">
          <Inbox className="size-6 text-muted" aria-hidden />
          <p className="mt-3 text-[17px] font-semibold">Nothing asked yet</p>
          <p className="mt-1 max-w-sm text-[15px] text-muted">
            When your AI asks one of your computers for something, it shows up here the moment it happens.
          </p>
        </div>
      )}
    </section>
  );
}
