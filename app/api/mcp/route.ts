import { createHash, randomInt } from "node:crypto";
import { admin, SITE } from "@/lib/server/admin";

// MCP server (Streamable HTTP, plain JSON responses). Your AI calls these tools; each one becomes
// a row in `requests`, the helper on that computer asks its person, and the answer comes back here.

export const maxDuration = 120;

const SERVER_INFO = { name: "bridge", version: "0.1.0" };
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const ONLINE_MS = 45_000;
const WAIT_MS = 50_000;
const POLL_MS = 150;
const FINISHED = new Set(["done", "failed", "denied", "expired"]);

type Owner = { id: string; name: string };
type Computer = {
  id: string;
  name: string;
  person: string | null;
  platform: string | null;
  home_dir: string | null;
  version: string | null;
  last_seen_at: string | null;
};
type Row = {
  id: string;
  kind: string;
  input: Record<string, unknown>;
  status: string;
  approval: string | null;
  result: Record<string, unknown> | null;
  progress: string[] | null;
  error: string | null;
  created_at: string;
  decided_at: string | null;
  finished_at: string | null;
  computer_id: string;
};
type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type ToolResult = { content: Content[]; isError?: boolean };

const INSTRUCTIONS = `Bridge lets you work on other computers, with permission. Each request shows a popup on that computer and the person there decides: Deny, Allow once, or Always allow. Write a short, honest reason for every request; the person reads it. If a request is denied, do not ask again for the same thing unless the user tells you to. Call list_computers first to see which computers are online. To add someone's computer, call add_computer and give the user the line it returns to send them. For a big job on another computer, ask_claude hands the whole task to Claude Code running there, which is much faster than many single steps.`;

const computerArg = {
  type: "string",
  description:
    'Computer name or id from list_computers. Leave it out when there is only one computer. Use "everyone" to ask every online computer at once (each person gets their own popup).',
};
const reasonArg = {
  type: "string",
  description: "One short sentence the person will read in the popup: why you need this.",
};

const TOOLS = [
  {
    name: "list_computers",
    description: "List the computers that joined your Bridge, with who uses them and whether Bridge is running there now.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "add_computer",
    description:
      "Make an invite and get the line the other person pastes into Terminal or PowerShell to join. By default it works once, for 24 hours. For a room full of people, set people to make one room code many computers can use.",
    inputSchema: {
      type: "object",
      properties: {
        people: { type: "number", description: "How many computers can join with this code. Default 1. Up to 500 for a room code." },
        hours: { type: "number", description: "How long the code works. Default 24 for one computer, 4 for a room code. Max 72." },
      },
    },
  },
  {
    name: "run_command",
    description:
      "Run a shell command on another computer (bash/zsh on Mac and Linux, PowerShell on Windows) and get its output. The person approves it first.",
    inputSchema: {
      type: "object",
      properties: {
        computer: computerArg,
        command: { type: "string", description: "The command to run." },
        reason: reasonArg,
        cwd: { type: "string", description: "Folder to run it in. Default: the home folder. ~ works." },
        timeout_seconds: { type: "number", description: "Stop it after this many seconds. Default 120, max 900." },
      },
      required: ["command", "reason"],
    },
  },
  {
    name: "read_file",
    description: "Get a copy of a file from another computer. Text comes back inline, images as images, anything else as a download link.",
    inputSchema: {
      type: "object",
      properties: {
        computer: computerArg,
        path: { type: "string", description: "File path. ~ is the home folder; a relative path starts there." },
        reason: reasonArg,
      },
      required: ["path", "reason"],
    },
  },
  {
    name: "list_folder",
    description: "See what is in a folder on another computer.",
    inputSchema: {
      type: "object",
      properties: {
        computer: computerArg,
        path: { type: "string", description: "Folder path. ~ is the home folder." },
        reason: reasonArg,
      },
      required: ["path", "reason"],
    },
  },
  {
    name: "write_file",
    description: "Save a text file on another computer. It will not replace an existing file unless overwrite is true.",
    inputSchema: {
      type: "object",
      properties: {
        computer: computerArg,
        path: { type: "string", description: "Where to save it. ~ is the home folder." },
        content: { type: "string", description: "The text to save." },
        overwrite: { type: "boolean", description: "Replace the file if it already exists. Default false." },
        reason: reasonArg,
      },
      required: ["path", "content", "reason"],
    },
  },
  {
    name: "screenshot",
    description: "See the screen of another computer right now (one screenshot).",
    inputSchema: { type: "object", properties: { computer: computerArg, reason: reasonArg }, required: ["reason"] },
  },
  {
    name: "ask_claude",
    description:
      "Hand a whole job to Claude Code running on another computer (for example: set up this project and run its tests). It works there at full speed and reports back. Needs Claude Code installed and signed in on that computer. Returns within about a minute; for longer jobs use check_request.",
    inputSchema: {
      type: "object",
      properties: {
        computer: computerArg,
        task: { type: "string", description: "The job, written as you would write it to Claude." },
        cwd: { type: "string", description: "Folder to work in. Default: the home folder." },
        timeout_seconds: { type: "number", description: "Stop after this many seconds. Default 900, max 3600." },
        reason: reasonArg,
      },
      required: ["task", "reason"],
    },
  },
  {
    name: "check_request",
    description: "Check on a request that was still waiting or running. Waits up to 30 seconds for it to finish.",
    inputSchema: {
      type: "object",
      properties: { request_id: { type: "string", description: "The request id from an earlier answer." } },
      required: ["request_id"],
    },
  },
];

// ---------- auth ----------

const keyCache = new Map<string, { owner: Owner; at: number }>();

async function ownerFor(req: Request): Promise<Owner | null> {
  const header = req.headers.get("authorization") ?? "";
  let key = /^bearer\s+/i.test(header) ? header.replace(/^bearer\s+/i, "").trim() : "";
  if (!key) key = new URL(req.url).searchParams.get("key") ?? "";
  if (!key.startsWith("brg_")) return null;

  const hash = createHash("sha256").update(key).digest("hex");
  const cached = keyCache.get(hash);
  if (cached && Date.now() - cached.at < 60_000) return cached.owner;

  const db = admin();
  const { data } = await db.from("api_keys").select("id, owner_id, owners(name)").eq("key_hash", hash).maybeSingle();
  if (!data) return null;
  const ownerRow = data.owners as unknown as { name: string } | null;
  const owner = { id: data.owner_id as string, name: ownerRow?.name ?? "You" };
  keyCache.set(hash, { owner, at: Date.now() });
  await db.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return owner;
}

// ---------- helpers ----------

const text = (t: string): Content => ({ type: "text", text: t });
const errorResult = (t: string): ToolResult => ({ content: [text(t)], isError: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isOnline = (c: Computer) => !!c.last_seen_at && Date.now() - Date.parse(c.last_seen_at) < ONLINE_MS;
const who = (c: Computer) => c.person || "the person there";
const label = (c: Computer) => (c.person ? `${c.person}'s computer "${c.name}"` : `the computer "${c.name}"`);

function ago(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function bytes(n: unknown): string {
  const v = typeof n === "number" ? n : 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

function seconds(from: string, to: string | null): string {
  if (!to) return "";
  return `${((Date.parse(to) - Date.parse(from)) / 1000).toFixed(1)} s`;
}

function str(v: unknown, max = 100_000): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

async function computersOf(owner: Owner): Promise<Computer[]> {
  const { data } = await admin()
    .from("computers")
    .select("id, name, person, platform, home_dir, version, last_seen_at")
    .eq("owner_id", owner.id)
    .order("created_at");
  return (data ?? []) as Computer[];
}

async function pickComputer(owner: Owner, ref: unknown): Promise<Computer | string> {
  const all = await computersOf(owner);
  if (all.length === 0) return "No computers have joined yet. Call add_computer to make an invite.";
  const q = typeof ref === "string" ? ref.trim().toLowerCase() : "";
  if (!q) {
    if (all.length === 1) return all[0];
    const online = all.filter(isOnline);
    if (online.length === 1) return online[0];
    return `Say which computer: ${all.map((c) => `"${c.name}"`).join(", ")}.`;
  }
  const exact = all.filter((c) => c.id === q || c.name.toLowerCase() === q || (c.person ?? "").toLowerCase() === q);
  const loose = exact.length
    ? exact
    : all.filter((c) => c.name.toLowerCase().includes(q) || (c.person ?? "").toLowerCase().includes(q));
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) {
    const online = loose.filter(isOnline);
    if (online.length === 1) return online[0];
    return `More than one computer matches "${ref}": ${loose.map((c) => `"${c.name}" (id ${c.id})`).join(", ")}. Use the id.`;
  }
  return `No computer matches "${ref}". Your computers: ${all.map((c) => `"${c.name}"`).join(", ")}.`;
}

async function fetchRow(id: string): Promise<Row | null> {
  const { data } = await admin()
    .from("requests")
    .select("id, kind, input, status, approval, result, progress, error, created_at, decided_at, finished_at, computer_id")
    .eq("id", id)
    .maybeSingle();
  return (data as Row) ?? null;
}

async function waitFor(id: string, ms: number): Promise<Row | null> {
  const until = Date.now() + ms;
  let row = await fetchRow(id);
  while (row && !FINISHED.has(row.status) && Date.now() < until) {
    await sleep(POLL_MS);
    row = await fetchRow(id);
  }
  return row;
}

async function ask(owner: Owner, c: Computer, kind: string, input: Record<string, unknown>, reason: string) {
  const { data, error } = await admin()
    .from("requests")
    .insert({ owner_id: owner.id, computer_id: c.id, kind, input, reason: reason || "No reason given." })
    .select("id")
    .single();
  if (error || !data) return errorResult("Could not send the request. Try again.");
  const row = await waitFor(data.id as string, isOnline(c) ? WAIT_MS : 15_000);
  if (!row) return errorResult("The request disappeared. The computer may have been removed.");
  return describe(row, c);
}

async function imageFrom(path: string, mime: string): Promise<Content | null> {
  const { data } = await admin().storage.from("transfers").download(path);
  if (!data || data.size > 3_500_000) return null;
  return { type: "image", data: Buffer.from(await data.arrayBuffer()).toString("base64"), mimeType: mime };
}

async function linkTo(path: string): Promise<string> {
  const { data } = await admin().storage.from("transfers").createSignedUrl(path, 3600);
  return data?.signedUrl ?? "";
}

function approvalNote(row: Row, c: Computer): string {
  if (row.approval === "once") return ` ${who(c)} allowed it once.`;
  if (row.approval === "always") return ` ${who(c)} chose Always allow.`;
  if (row.approval === "auto") return ` Allowed automatically (${who(c)} chose Always allow earlier).`;
  return "";
}

async function describe(row: Row, c: Computer): Promise<ToolResult> {
  const id = row.id;
  const r = (row.result ?? {}) as Record<string, unknown>;
  switch (row.status) {
    case "waiting": {
      // Re-read the heartbeat: the copy in c is from before the wait.
      const { data } = await admin().from("computers").select("last_seen_at").eq("id", c.id).maybeSingle();
      const online = isOnline({ ...c, last_seen_at: (data?.last_seen_at as string | null) ?? c.last_seen_at });
      return {
        content: [
          text(
            online
              ? `Waiting for ${who(c)} to answer the popup on "${c.name}". Request id: ${id}. Call check_request with it in a little while.`
              : `${label(c)} is not running Bridge right now (last seen ${ago(c.last_seen_at)}). The request waits 3 minutes in case they open it. Request id: ${id}.`,
          ),
        ],
      };
    }
    case "running": {
      const lines = (row.progress ?? []).slice(-15);
      return {
        content: [
          text(
            `Still running on "${c.name}".${approvalNote(row, c)} Request id: ${id}. Call check_request with it to keep waiting.` +
              (lines.length ? `\n\nLatest progress:\n${lines.join("\n")}` : ""),
          ),
        ],
      };
    }
    case "denied": {
      const waited = row.decided_at ? Date.parse(row.decided_at) - Date.parse(row.created_at) : 0;
      return errorResult(
        waited >= 115_000
          ? `Nobody answered the popup on "${c.name}" within 2 minutes, so it was denied. ${who(c)} may be away.`
          : `${who(c)} clicked Deny on "${c.name}". Do not ask again for the same thing unless the user says to.`,
      );
    }
    case "expired":
      return errorResult(`This request expired before "${c.name}" saw it. Bridge was not running there.`);
    case "failed":
      return errorResult(`It failed on "${c.name}": ${row.error ?? "unknown error"}`);
  }

  const took = seconds(row.created_at, row.finished_at);
  const note = approvalNote(row, c);
  switch (row.kind) {
    case "run": {
      const out = str(r.output);
      return {
        content: [
          text(
            `Ran on "${c.name}" in ${str(r.cwd) || "~"}: exit code ${r.exit_code ?? "none"}${r.signal ? ` (stopped by ${r.signal})` : ""}, ${took}.${note}` +
              (r.truncated ? "\nOnly the last 60,000 characters of output are shown." : "") +
              `\n----- output -----\n${out || "(no output)"}`,
          ),
        ],
      };
    }
    case "read": {
      const name = str(r.path) || str(row.input.path);
      const mime = str(r.mime) || "application/octet-stream";
      if (typeof r.text === "string") {
        return { content: [text(`${name} on "${c.name}" (${bytes(r.size)}, ${took}).${note}\n----- file -----\n${r.text}`)] };
      }
      const path = str(r.storage_path);
      if (path && /^image\/(png|jpeg|gif|webp)$/.test(mime)) {
        const img = await imageFrom(path, mime);
        if (img) return { content: [text(`${name} on "${c.name}" (${bytes(r.size)}, ${took}).${note}`), img] };
      }
      const link = path ? await linkTo(path) : "";
      return {
        content: [
          text(
            `${name} on "${c.name}" is ${bytes(r.size)} (${mime}), ${took}.${note}` +
              (link ? `\nDownload link (works for 1 hour): ${link}` : "\nThe file did not upload."),
          ),
        ],
      };
    }
    case "list": {
      const entries = (Array.isArray(r.entries) ? r.entries : []) as {
        name: string;
        type: string;
        size: number | null;
        modified: string | null;
      }[];
      const lines = entries.map((e) =>
        e.type === "folder"
          ? `${e.name}/`
          : `${e.name}${e.type === "link" ? " (link)" : ""}  ${e.size != null ? bytes(e.size) : ""}${e.modified ? `  ${e.modified.slice(0, 10)}` : ""}`,
      );
      return {
        content: [
          text(
            `${str(r.path)} on "${c.name}": ${r.total ?? entries.length} items${r.truncated ? `, first ${entries.length} shown` : ""}, ${took}.${note}\n` +
              lines.join("\n"),
          ),
        ],
      };
    }
    case "write":
      return {
        content: [
          text(`Saved ${bytes(r.bytes)} to ${str(r.path)} on "${c.name}"${r.created === false ? ", replacing the old file" : ""}, ${took}.${note}`),
        ],
      };
    case "screen": {
      const mime = str(r.mime) || "image/jpeg";
      const img = await imageFrom(str(r.storage_path), mime);
      const caption = `Screen of "${c.name}" (${r.width ?? "?"} x ${r.height ?? "?"}, ${bytes(r.size)}), ${took}.${note}`;
      if (img) return { content: [text(caption), img] };
      const link = await linkTo(str(r.storage_path));
      return { content: [text(`${caption}\nThe image is too big to show here. Link (1 hour): ${link}`)] };
    }
    case "claude": {
      const steps = (row.progress ?? []).slice(-10);
      return {
        content: [
          text(
            `Claude on "${c.name}" finished in ${took}${r.turns ? ` (${r.turns} turns)` : ""}.${note}` +
              (steps.length ? `\n\nLast steps:\n${steps.join("\n")}` : "") +
              `\n\n----- Claude's answer -----\n${str(r.output) || "(no answer)"}`,
          ),
        ],
      };
    }
  }
  return { content: [text(`Done on "${c.name}".${note}\n${JSON.stringify(r).slice(0, 20_000)}`)] };
}

function inviteCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 8; i++) code += alphabet[randomInt(alphabet.length)];
  return code;
}

function clampSeconds(v: unknown, dflt: number, max: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : dflt;
  return Math.min(Math.max(n, 1), max);
}

// ---------- tools ----------

// Turns a tool call into a request kind and input, or an error sentence.
function buildRequest(name: string, args: Record<string, unknown>): { kind: string; input: Record<string, unknown> } | string {
  switch (name) {
    case "run_command": {
      const command = str(args.command, 20_000).trim();
      if (!command) return "Give the command to run.";
      const input: Record<string, unknown> = { command, timeout: clampSeconds(args.timeout_seconds, 120, 900) };
      if (str(args.cwd).trim()) input.cwd = str(args.cwd, 1000).trim();
      return { kind: "run", input };
    }
    case "read_file": {
      const path = str(args.path, 2000).trim();
      if (!path) return "Give the file path.";
      return { kind: "read", input: { path } };
    }
    case "list_folder":
      return { kind: "list", input: { path: str(args.path, 2000).trim() || "~" } };
    case "write_file": {
      const path = str(args.path, 2000).trim();
      if (!path) return "Give the path to save to.";
      if (typeof args.content !== "string") return "Give the text to save.";
      if (args.content.length > 1_000_000) return "That is too much text for one file (limit 1,000,000 characters).";
      return { kind: "write", input: { path, content: args.content, overwrite: args.overwrite === true } };
    }
    case "screenshot":
      return { kind: "screen", input: {} };
    case "ask_claude": {
      const task = str(args.task, 20_000).trim();
      if (!task) return "Give the job for Claude.";
      const input: Record<string, unknown> = { task, timeout: clampSeconds(args.timeout_seconds, 900, 3600) };
      if (str(args.cwd).trim()) input.cwd = str(args.cwd, 1000).trim();
      return { kind: "claude", input };
    }
  }
  return `Unknown tool: ${name}`;
}

async function fetchRows(ids: string[]): Promise<Row[]> {
  const { data } = await admin()
    .from("requests")
    .select("id, kind, input, status, approval, result, progress, error, created_at, decided_at, finished_at, computer_id")
    .in("id", ids);
  return (data ?? []) as Row[];
}

// Sends the same request to every online computer at once. Each person still gets their own popup.
async function askEveryone(owner: Owner, kind: string, input: Record<string, unknown>, reason: string): Promise<ToolResult> {
  const online = (await computersOf(owner)).filter(isOnline);
  if (online.length === 0) return errorResult("No computers are online right now.");

  const { data, error } = await admin()
    .from("requests")
    .insert(online.map((c) => ({ owner_id: owner.id, computer_id: c.id, kind, input, reason: reason || "No reason given." })))
    .select("id");
  if (error || !data) return errorResult("Could not send the requests. Try again.");

  const ids = data.map((d) => d.id as string);
  const until = Date.now() + WAIT_MS;
  let rows = await fetchRows(ids);
  while (rows.some((r) => !FINISHED.has(r.status)) && Date.now() < until) {
    await sleep(300);
    rows = await fetchRows(ids);
  }

  const byId = new Map(online.map((c) => [c.id, c]));
  const parts: Content[] = [];
  let images = 0;
  let done = 0;
  let denied = 0;
  let open = 0;
  let failed = 0;
  for (const row of rows) {
    const c = byId.get(row.computer_id);
    if (!c) continue;
    if (row.status === "done") done++;
    else if (row.status === "denied") denied++;
    else if (row.status === "failed" || row.status === "expired") failed++;
    else open++;
    const res = await describe(row, c);
    for (const part of res.content) {
      if (part.type === "image") {
        if (images < 4) {
          parts.push(part);
          images++;
        } else {
          parts.push(text(`(Screenshot of "${c.name}" left out to keep this answer small. It is on the live view.)`));
        }
      } else {
        parts.push(text(`[${c.name}] ${part.text.length > 4000 ? `${part.text.slice(0, 4000)}\n(cut to 4,000 characters)` : part.text}`));
      }
    }
  }
  const header =
    `Asked ${online.length} online computer${online.length === 1 ? "" : "s"}: ${done} answered, ${denied} denied, ${failed} failed, ${open} still waiting.` +
    (open ? " Use check_request with the request ids below for the ones still waiting." : "");
  return { content: [text(header), ...parts] };
}


async function callTool(owner: Owner, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  const reason = str(args.reason, 500).trim();

  if (name === "list_computers") {
    const all = await computersOf(owner);
    if (all.length === 0) return { content: [text("No computers yet. Call add_computer to make an invite.")] };
    const lines = all.map(
      (c) =>
        `- "${c.name}"${c.person ? ` (${c.person})` : ""}: ${isOnline(c) ? "ONLINE" : `offline, last seen ${ago(c.last_seen_at)}`}, ${c.platform ?? "unknown system"}, home ${c.home_dir ?? "?"}, id ${c.id}`,
    );
    return { content: [text(`${owner.name}'s computers:\n${lines.join("\n")}`)] };
  }

  if (name === "add_computer") {
    const people = clampSeconds(args.people, 1, 500);
    const hours = clampSeconds(args.hours, people > 1 ? 4 : 24, 72);
    const expires = new Date(Date.now() + hours * 3_600_000).toISOString();
    let code = "";
    for (let tries = 0; tries < 5 && !code; tries++) {
      const candidate = inviteCode();
      const { error } = await admin()
        .from("invites")
        .insert({ code: candidate, owner_id: owner.id, max_uses: people, expires_at: expires });
      if (!error) code = candidate;
    }
    if (!code) return errorResult("Could not make an invite. Try again.");
    const shown = `${code.slice(0, 4)}-${code.slice(4)}`;
    const scope =
      people > 1
        ? `Room code ${shown} is ready. Up to ${people} computers can join with it in the next ${hours} hours. Put this on screen or send it to everyone:`
        : `Invite ${shown} is ready. It works once, for ${hours} hours. Give the user this to send to the other person:`;
    return {
      content: [
        text(
          `${scope}\n\n` +
            `Easiest: send this link. It shows the right steps for their computer:\n  ${SITE}/j/${shown}\n\n` +
            `Or send the line for their computer.\n` +
            `Mac or Linux (paste into Terminal):\n  curl -fsSL ${SITE}/install.sh | sh -s ${shown}\n\n` +
            `Windows (paste into PowerShell):\n  $env:BRIDGE_CODE='${shown}'; irm ${SITE}/install.ps1 | iex\n\n` +
            `Bridge stays on while that window is open. Each person sees a popup for every request. New computers appear in list_computers once they join.`,
        ),
      ],
    };
  }

  if (name === "check_request") {
    const id = str(args.request_id, 64).trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return errorResult("That is not a request id.");
    const first = await fetchRow(id);
    if (!first) return errorResult("No request has that id.");
    const { data: c } = await admin()
      .from("computers")
      .select("id, name, person, platform, home_dir, version, last_seen_at, owner_id")
      .eq("id", first.computer_id)
      .maybeSingle();
    if (!c || c.owner_id !== owner.id) return errorResult("No request has that id.");
    const row = FINISHED.has(first.status) ? first : await waitFor(id, 30_000);
    return describe(row ?? first, c as Computer);
  }

  if (typeof args.computer === "string" && /^(everyone|everybody|all|all computers|every computer)$/i.test(args.computer.trim())) {
    const one = buildRequest(name, args);
    if (typeof one === "string") return errorResult(one);
    if (!["run", "read", "list", "screen"].includes(one.kind)) {
      return errorResult("Only run_command, read_file, list_folder and screenshot can go to everyone at once.");
    }
    return askEveryone(owner, one.kind, one.input, reason);
  }

  const picked = await pickComputer(owner, args.computer);
  if (typeof picked === "string") return errorResult(picked);
  const c = picked;

  const one = buildRequest(name, args);
  if (typeof one === "string") return errorResult(one);
  return ask(owner, c, one.kind, one.input, reason);
}

// ---------- JSON-RPC ----------

type Message = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

async function handle(msg: Message, owner: Owner) {
  if (msg.id === undefined || msg.id === null) return null; // notification
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id, result });
  const error = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message } });

  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        return reply(await callTool(owner, name, args));
      } catch (e) {
        return reply(errorResult(`Bridge had a problem: ${e instanceof Error ? e.message : String(e)}`));
      }
    }
    default:
      return error(-32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(req: Request) {
  const owner = await ownerFor(req);
  if (!owner) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: `Missing or wrong Bridge key. Make one at ${SITE}/dashboard` } },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as Message[];
  const replies = [];
  for (const m of messages) {
    const r = await handle(m, owner);
    if (r) replies.push(r);
  }
  if (replies.length === 0) return new Response(null, { status: 202 });
  return Response.json(batch ? replies : replies[0]);
}

export async function GET() {
  return new Response("Bridge MCP server. Send JSON-RPC with POST.", { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
