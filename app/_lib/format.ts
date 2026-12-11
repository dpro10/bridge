import type {
  Approval,
  BridgeRequest,
  ClaudeResult,
  Computer,
  Kind,
  ListResult,
  ReadResult,
  RunResult,
  Status,
} from "./types";

// A computer is online when its helper wrote last_seen_at less than 45 seconds ago.
export const ONLINE_MS = 45_000;

export function isOnline(c: Pick<Computer, "last_seen_at">, now: number): boolean {
  if (!c.last_seen_at) return false;
  return now - Date.parse(c.last_seen_at) < ONLINE_MS;
}

// Parses timestamps from both PostgREST ("2026-12-11T00:48:15.31+00:00") and
// Postgres text form ("2026-12-11 00:48:15.31+00"), which some Realtime payloads use.
export function ms(iso: string | null | undefined): number | null {
  if (!iso) return null;
  let t = Date.parse(iso);
  if (Number.isNaN(t)) {
    const m = iso.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}(?::?\d{2})?)?$/);
    if (m) {
      const frac = m[3] ? m[3].slice(0, 4) : "";
      let zone = m[4] ?? "Z";
      if (/^[+-]\d{2}$/.test(zone)) zone += ":00";
      else if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
      t = Date.parse(`${m[1]}T${m[2]}${frac}${zone}`);
    }
  }
  return Number.isNaN(t) ? null : t;
}

export function timeAgo(iso: string | null | undefined, now: number): string {
  const t = ms(iso);
  if (t === null) return "never";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return d === 1 ? "yesterday" : `${d} days ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function timeLeft(iso: string, now: number): string {
  const t = ms(iso);
  if (t === null) return "";
  const s = Math.max(0, Math.round((t - now) / 1000));
  if (s < 60) return `${s} s left`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min left`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min left` : `${h} h left`;
}

export function formatDuration(msValue: number | null | undefined): string {
  if (msValue === null || msValue === undefined || Number.isNaN(msValue)) return "";
  const v = Math.max(0, msValue);
  if (v < 100) return "under 0.1 s";
  if (v < 10_000) return `${(v / 1000).toFixed(1)} s`;
  const s = Math.round(v / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  if (m < 60) return rs ? `${m} min ${rs} s` : `${m} min`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm ? `${h} h ${rm} min` : `${h} h`;
}

export function between(a: string | null | undefined, b: string | null | undefined): number | null {
  const x = ms(a);
  const y = ms(b);
  if (x === null || y === null) return null;
  return y - x;
}

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "";
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

export function clockTime(iso: string | null | undefined): string {
  const t = ms(iso);
  if (t === null) return "";
  return new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function platformLabel(p: string | null | undefined): string {
  if (!p) return "";
  const v = p.toLowerCase();
  if (v.startsWith("darwin") || v.startsWith("mac")) return "Mac";
  if (v.startsWith("win")) return "Windows";
  if (v.startsWith("linux")) return "Linux";
  return p;
}

export function possessive(name: string): string {
  const n = name.trim() || "Your";
  if (n === "Your") return n;
  return /s$/i.test(n) ? `${n}'` : `${n}'s`;
}

export function personOf(c: Computer | undefined): string | null {
  const p = c?.person?.trim();
  return p ? p : null;
}

// The two lines the other person pastes, built for the site they are on.
export function installLines(origin: string, code: string) {
  const c = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return {
    unix: `curl -fsSL ${origin}/install.sh | sh -s ${c}`,
    windows: `$env:BRIDGE_CODE='${c}'; irm ${origin}/install.ps1 | iex`,
  };
}

export function formatCode(code: string): string {
  const c = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

// Show /Users/ana/notes.txt as ~/notes.txt when we know the home folder.
export function tilde(path: string | undefined | null, home: string | null | undefined): string {
  if (!path) return "";
  if (home && home.length > 1 && (path === home || path.startsWith(home + "/") || path.startsWith(home + "\\"))) {
    return "~" + path.slice(home.length);
  }
  return path;
}

export const KIND_LABEL: Record<Kind, string> = {
  run: "Run a command",
  read: "Read a file",
  list: "List a folder",
  write: "Write a file",
  screen: "Screenshot",
  claude: "Job for Claude",
};

export const STATUS_LABEL: Record<Status, string> = {
  waiting: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
  denied: "Denied",
  expired: "Expired",
};

export function approvalLabel(a: Approval | null | undefined): string {
  switch (a) {
    case "once":
      return "Allowed once";
    case "always":
      return "Always allowed";
    case "auto":
      return "Allowed automatically";
    case "denied":
      return "Denied";
    default:
      return "";
  }
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

// The one-line summary of what was asked: the command, the path, "Screenshot", or the job.
export function summarize(r: Pick<BridgeRequest, "kind" | "input">): { text: string; mono: boolean } {
  const input = r.input ?? {};
  switch (r.kind) {
    case "run":
      return { text: str(input.command) || "(no command)", mono: true };
    case "read":
    case "list":
    case "write":
      return { text: str(input.path) || (r.kind === "list" ? "~" : "(no path)"), mono: true };
    case "screen":
      return { text: "Screenshot", mono: false };
    case "claude":
      return { text: str(input.task) || "(no task)", mono: false };
    default:
      return { text: String(r.kind), mono: false };
  }
}

// The short label a result carries back in the live view: "exit 0", "42 entries", "Saved".
export function shortResult(r: BridgeRequest): string {
  if (r.status === "denied") return "Denied";
  if (r.status === "expired") return "Expired";
  if (r.status === "failed") return "Failed";
  const res = (r.result ?? {}) as Record<string, unknown>;
  switch (r.kind) {
    case "run": {
      const rr = res as RunResult;
      if (typeof rr.exit_code === "number") return `exit ${rr.exit_code}`;
      if (rr.signal) return `stopped: ${rr.signal}`;
      return "Done";
    }
    case "list": {
      const lr = res as ListResult;
      const n = typeof lr.total === "number" ? lr.total : (lr.entries?.length ?? 0);
      return `${n} ${n === 1 ? "entry" : "entries"}`;
    }
    case "read": {
      const rr = res as ReadResult;
      const size = formatBytes(rr.size);
      return size ? `Read ${size}` : "Read";
    }
    case "write":
      return "Saved";
    case "screen":
      return "Screenshot";
    case "claude": {
      const cr = res as ClaudeResult;
      return typeof cr.seconds === "number" ? `Job done in ${formatDuration(cr.seconds * 1000)}` : "Job done";
    }
    default:
      return "Done";
  }
}

export function isGoodResult(r: BridgeRequest): boolean {
  if (r.status !== "done") return false;
  if (r.kind === "run") {
    const code = (r.result as RunResult | null)?.exit_code;
    return code === 0 || code === undefined || code === null;
  }
  return true;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function lastLines(text: string, n: number): { lines: string[]; total: number } {
  const all = text.replace(/\n$/, "").split("\n");
  return { lines: all.slice(-n), total: all.length };
}
