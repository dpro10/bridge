"use client";

import { useState } from "react";
import { Download, File, FileQuestion, Folder, Link2, LoaderCircle, Trash2 } from "lucide-react";
import clsx from "clsx";
import { formatBytes, formatDuration, lastLines, tilde } from "../_lib/format";
import { useSignedUrl } from "../_lib/signed-url";
import type {
  BridgeRequest,
  ClaudeResult,
  ListEntry,
  ListResult,
  ReadResult,
  RunResult,
  ScreenResult,
  WriteResult,
} from "../_lib/types";
import { SignedImage } from "./signed-image";
import { Since } from "./time-ago";

const pre =
  "rounded-xl bg-night px-3.5 py-3 font-mono text-[13px] leading-relaxed text-snow whitespace-pre-wrap [overflow-wrap:anywhere]";

function ShowMore({ open, onToggle, more, less }: { open: boolean; onToggle: () => void; more: string; less: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="mt-2 rounded-md text-[13px] font-semibold text-ink underline decoration-line-2 underline-offset-4 hover:decoration-ink"
    >
      {open ? less : more}
    </button>
  );
}

function Deleted() {
  return (
    <p className="flex items-center gap-2 rounded-xl border border-dashed border-line-2 bg-paper px-3.5 py-3 text-sm text-muted">
      <Trash2 className="size-4" aria-hidden />
      Deleted after 24 hours
    </p>
  );
}

function OutputBlock({ text, lines = 30 }: { text: string; lines?: number }) {
  const [open, setOpen] = useState(false);
  const all = lastLines(text, Number.MAX_SAFE_INTEGER);
  const shown = open ? all.lines : all.lines.slice(-lines);
  return (
    <div>
      <pre className={clsx(pre, "max-h-[32rem] overflow-auto")}>{text ? shown.join("\n") : <span className="text-fog">No output.</span>}</pre>
      {all.total > lines ? (
        <ShowMore
          open={open}
          onToggle={() => setOpen((v) => !v)}
          more={`Show all ${all.total} lines`}
          less={`Show the last ${lines} lines`}
        />
      ) : null}
    </div>
  );
}

export function ExitBadge({ code, signal }: { code?: number | null; signal?: string | null }) {
  if (typeof code === "number") {
    return (
      <span
        className={clsx(
          "inline-flex h-6 items-center rounded-md px-2 font-mono text-xs font-semibold",
          code === 0 ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad",
        )}
      >
        exit {code}
      </span>
    );
  }
  if (signal) {
    return (
      <span className="inline-flex h-6 items-center rounded-md bg-bad-soft px-2 font-mono text-xs font-semibold text-bad">
        stopped by {signal}
      </span>
    );
  }
  return null;
}

function RunView({ r, home }: { r: RunResult; home: string | null }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
        <ExitBadge code={r.exit_code} signal={r.signal} />
        {typeof r.seconds === "number" ? <span>ran for {formatDuration(r.seconds * 1000)}</span> : null}
        {r.cwd ? <span className="font-mono">in {tilde(r.cwd, home)}</span> : null}
      </div>
      <OutputBlock text={r.output ?? ""} />
      {r.truncated ? <p className="text-xs text-muted">Only the last 60,000 characters came back.</p> : null}
    </div>
  );
}

function entryDate(v: ListEntry["modified"]): string {
  if (v === null || v === undefined || v === "") return "";
  let t: number;
  if (typeof v === "number") t = v < 1e12 ? v * 1000 : v;
  else t = Date.parse(v);
  if (Number.isNaN(t)) return "";
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}

function EntryIcon({ type }: { type: ListEntry["type"] }) {
  const cls = "size-4 shrink-0";
  if (type === "folder") return <Folder className={clsx(cls, "text-accent-ink")} aria-hidden />;
  if (type === "file") return <File className={clsx(cls, "text-muted")} aria-hidden />;
  if (type === "link") return <Link2 className={clsx(cls, "text-muted")} aria-hidden />;
  return <FileQuestion className={clsx(cls, "text-muted")} aria-hidden />;
}

function ListView({ r, home }: { r: ListResult; home: string | null }) {
  const [open, setOpen] = useState(false);
  const entries = Array.isArray(r.entries) ? r.entries : [];
  const total = typeof r.total === "number" ? r.total : entries.length;
  const shown = open ? entries : entries.slice(0, 12);
  return (
    <div>
      <p className="text-[13px] text-muted">
        <span className="font-mono text-ink-2">{tilde(r.path, home) || "~"}</span> · {total} {total === 1 ? "entry" : "entries"}
        {r.truncated ? `, the first ${entries.length} shown` : ""}
      </p>
      {entries.length ? (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line">
          {shown.map((e, i) => (
            <li key={`${e.name}-${i}`} className="flex items-center gap-3 bg-card px-3 py-2 text-sm">
              <EntryIcon type={e.type} />
              <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={e.name}>
                {e.name}
                {e.type === "folder" ? "/" : ""}
              </span>
              <span className="w-16 shrink-0 text-right text-[13px] text-muted tabular-nums">
                {e.type === "file" ? formatBytes(e.size ?? null) : ""}
              </span>
              <span className="hidden w-24 shrink-0 text-right text-[13px] text-muted sm:block">
                {entryDate(e.modified)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">The folder is empty.</p>
      )}
      {entries.length > 12 ? (
        <ShowMore open={open} onToggle={() => setOpen((v) => !v)} more={`Show all ${entries.length}`} less="Show fewer" />
      ) : null}
    </div>
  );
}

function downloadText(text: string, name: string, mime?: string) {
  const blob = new Blob([text], { type: mime || "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name || "file.txt";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function StorageDownload({ path, name }: { path: string; name: string }) {
  const { url, loading, failed } = useSignedUrl(path, name || "download");
  if (failed) return <span className="text-[13px] text-bad">The download link did not work.</span>;
  return (
    <a
      href={url ?? undefined}
      aria-disabled={loading}
      className={clsx(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-2 bg-card px-2.5 text-[13px] font-semibold hover:border-ink",
        loading && "pointer-events-none opacity-60",
      )}
    >
      {loading ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Download className="size-3.5" aria-hidden />}
      Download
    </a>
  );
}

function ReadView({ r, home, computer }: { r: ReadResult; home: string | null; computer: string }) {
  const [open, setOpen] = useState(false);
  const name = r.name || (r.path ? r.path.split(/[\\/]/).pop() : "") || "file";
  const isImage = (r.mime ?? "").startsWith("image/");
  const textLines = typeof r.text === "string" ? lastLines(r.text, Number.MAX_SAFE_INTEGER) : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted">
        <span className="font-mono text-ink-2">{tilde(r.path, home) || name}</span>
        {typeof r.size === "number" ? <span>{formatBytes(r.size)}</span> : null}
        {r.mime ? <span>{r.mime}</span> : null}
        {typeof r.text === "string" ? (
          <button
            type="button"
            onClick={() => downloadText(r.text ?? "", name, r.mime)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-2 bg-card px-2.5 text-[13px] font-semibold text-ink hover:border-ink"
          >
            <Download className="size-3.5" aria-hidden />
            Download
          </button>
        ) : r.storage_path && !r.file_deleted ? (
          <StorageDownload path={r.storage_path} name={name} />
        ) : null}
      </div>

      {textLines ? (
        <div>
          <pre className={clsx(pre, "max-h-[32rem] overflow-auto")}>
            {r.text ? (open ? textLines.lines : textLines.lines.slice(0, 40)).join("\n") : <span className="text-fog">The file is empty.</span>}
          </pre>
          {textLines.total > 40 ? (
            <ShowMore
              open={open}
              onToggle={() => setOpen((v) => !v)}
              more={`Show all ${textLines.total} lines`}
              less="Show the first 40 lines"
            />
          ) : null}
        </div>
      ) : r.file_deleted ? (
        <Deleted />
      ) : r.storage_path && isImage ? (
        <SignedImage path={r.storage_path} alt={`${name} from ${computer}`} className="max-w-xl" />
      ) : r.storage_path ? (
        <p className="text-sm text-muted">This file is too big or not text, so it came as a download.</p>
      ) : null}
    </div>
  );
}

function ScreenView({ r, computer }: { r: ScreenResult; computer: string }) {
  if (r.file_deleted) return <Deleted />;
  if (!r.storage_path) return <p className="text-sm text-muted">No picture came back.</p>;
  return (
    <div className="space-y-2">
      <SignedImage
        path={r.storage_path}
        alt={`Screenshot of ${computer}`}
        width={r.width}
        height={r.height}
        className="max-w-2xl"
      />
      <p className="text-[13px] text-muted">
        {r.width && r.height ? `${r.width} × ${r.height}` : null}
        {r.size ? ` · ${formatBytes(r.size)}` : null}
        {" · "}Click the picture to open it full size.
      </p>
    </div>
  );
}

function WriteView({ r, home }: { r: WriteResult; home: string | null }) {
  return (
    <p className="text-[15px] text-ink-2">
      Saved {typeof r.bytes === "number" ? formatBytes(r.bytes) : "the file"} to{" "}
      <span className="font-mono text-[13px] text-ink">{tilde(r.path, home)}</span>.{" "}
      <span className="text-muted">{r.created === false ? "It replaced the old file." : "It is a new file."}</span>
    </p>
  );
}

export function Steps({ lines, live }: { lines: string[]; live: boolean }) {
  if (!lines.length) return null;
  return (
    <ol className="max-h-72 space-y-1.5 overflow-auto rounded-xl border border-line bg-paper px-3.5 py-3">
      {lines.map((l, i) => {
        const last = i === lines.length - 1;
        return (
          <li key={i} className="flex gap-2.5 text-[13px] leading-snug">
            {live && last ? (
              <LoaderCircle className="mt-0.5 size-3.5 shrink-0 text-accent-ink motion-safe:animate-spin" aria-hidden />
            ) : (
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-line-2" aria-hidden />
            )}
            <span className={clsx("min-w-0 [overflow-wrap:anywhere]", live && last ? "text-ink" : "text-ink-2")}>{l}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ClaudeView({ r, progress }: { r: ClaudeResult; progress: string[] }) {
  const meta = [
    typeof r.seconds === "number" ? `took ${formatDuration(r.seconds * 1000)}` : "",
    typeof r.turns === "number" ? `${r.turns} ${r.turns === 1 ? "turn" : "turns"}` : "",
    typeof r.cost_usd === "number" ? `$${r.cost_usd < 0.01 ? r.cost_usd.toFixed(4) : r.cost_usd.toFixed(2)}` : "",
  ].filter(Boolean);
  return (
    <div className="space-y-2.5">
      <Steps lines={progress} live={false} />
      {r.output ? (
        <div className="rounded-xl border border-line bg-card px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
          {r.output}
        </div>
      ) : null}
      {meta.length ? <p className="text-[13px] text-muted">{meta.join(" · ")}</p> : null}
    </div>
  );
}

// What came back, or what is happening now, for one request.
export function RequestBody({
  req,
  computerName,
  person,
  home,
}: {
  req: BridgeRequest;
  computerName: string;
  person: string | null;
  home: string | null;
}) {
  const res = (req.result ?? {}) as Record<string, unknown>;

  if (req.status === "waiting") {
    return (
      <p className="text-sm text-muted">
        Nothing runs until {person ?? "the person there"} answers. No answer in 2 minutes counts as Deny.
      </p>
    );
  }

  if (req.status === "running") {
    if (req.kind === "run") {
      return (
        <div className="space-y-2">
          <p className="text-[13px] text-muted">
            Running for <Since ts={req.decided_at ?? req.created_at} />
          </p>
          {req.progress.length ? <pre className={pre}>{req.progress.slice(-12).join("\n")}</pre> : null}
        </div>
      );
    }
    if (req.kind === "claude") {
      return (
        <div className="space-y-2">
          <p className="text-[13px] text-muted">
            Claude is working on {computerName}. <Since ts={req.decided_at ?? req.created_at} /> so far.
          </p>
          <Steps lines={req.progress} live />
        </div>
      );
    }
    return <p className="text-sm text-muted">Working on it.</p>;
  }

  if (req.status === "denied") {
    return (
      <p className="text-sm text-ink-2">
        {person ? `${person} said no.` : "The person said no."}
        {req.error ? <span className="text-muted"> {req.error}</span> : null}
      </p>
    );
  }

  if (req.status === "expired") {
    return (
      <p className="text-sm text-ink-2">
        {computerName} did not pick this up within 3 minutes, so it expired.
        {req.error ? <span className="text-muted"> {req.error}</span> : null}
      </p>
    );
  }

  const failedNote =
    req.status === "failed" ? (
      <p className="rounded-xl border border-bad/20 bg-bad-soft px-3.5 py-2.5 text-sm text-bad [overflow-wrap:anywhere]">
        {req.error || "It did not work."}
      </p>
    ) : null;

  const hasResult = req.result && Object.keys(req.result).length > 0;
  if (!hasResult) return failedNote;

  let body: React.ReactNode = null;
  switch (req.kind) {
    case "run":
      body = <RunView r={res as RunResult} home={home} />;
      break;
    case "list":
      body = <ListView r={res as ListResult} home={home} />;
      break;
    case "read":
      body = <ReadView r={res as ReadResult} home={home} computer={computerName} />;
      break;
    case "screen":
      body = <ScreenView r={res as ScreenResult} computer={computerName} />;
      break;
    case "write":
      body = <WriteView r={res as WriteResult} home={home} />;
      break;
    case "claude":
      body = <ClaudeView r={res as ClaudeResult} progress={req.progress} />;
      break;
  }
  return (
    <div className="space-y-2.5">
      {failedNote}
      {body}
    </div>
  );
}
