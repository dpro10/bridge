"use client";

import { memo } from "react";
import { Inbox } from "lucide-react";
import clsx from "clsx";
import { approvalLabel, between, formatDuration, KIND_LABEL, personOf, summarize } from "../_lib/format";
import type { BridgeRequest, Computer } from "../_lib/types";
import { KindIcon } from "../_components/kind-icon";
import { RequestBody } from "../_components/results";
import { StatusChip } from "../_components/status-chip";
import { TimeAgo } from "../_components/time-ago";
import { card } from "../_components/ui";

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
          {shown.map((r) => (
            <FeedItem key={r.id} req={r} computer={byId.get(r.computer_id)} />
          ))}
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
