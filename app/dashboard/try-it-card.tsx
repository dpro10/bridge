"use client";

import { useState } from "react";
import { LoaderCircle, Send } from "lucide-react";
import clsx from "clsx";
import { getSupabase } from "@/lib/supabase-browser";
import { useNow } from "../_lib/use-now";
import { isOnline } from "../_lib/format";
import { REQUEST_COLUMNS, type BridgeRequest, type Computer, type Kind } from "../_lib/types";
import { KindIcon } from "../_components/kind-icon";
import { button, card, fieldLabel, input } from "../_components/ui";

const EVERYONE = "everyone";
const KINDS: { kind: Kind; label: string }[] = [
  { kind: "run", label: "Run" },
  { kind: "list", label: "List" },
  { kind: "read", label: "Read" },
  { kind: "screen", label: "Screenshot" },
];

export function TryItCard({
  uid,
  computers,
  onSent,
}: {
  uid: string;
  computers: Computer[];
  onSent: (r: BridgeRequest) => void;
}) {
  const now = useNow(5000);
  const [target, setTarget] = useState<string>("");
  const [kind, setKind] = useState<Kind>("run");
  const [command, setCommand] = useState("");
  const [cwd, setCwd] = useState("");
  const [path, setPath] = useState("");
  const [reason, setReason] = useState("A quick test from the Bridge website.");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const online = computers.filter((c) => isOnline(c, now));
  const fallback = online[0]?.id ?? computers[0]?.id ?? "";
  const chosen = target && (target === EVERYONE || computers.some((c) => c.id === target)) ? target : fallback;
  const chosenComputer = computers.find((c) => c.id === chosen);
  const chosenOffline = chosenComputer ? !isOnline(chosenComputer, now) : false;

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !chosen) return;
    let payload: Record<string, unknown> = {};
    if (kind === "run") {
      if (!command.trim()) {
        setNote({ tone: "bad", text: "Type a command to run." });
        return;
      }
      payload = cwd.trim() ? { command: command.trim(), cwd: cwd.trim() } : { command: command.trim() };
    } else if (kind === "list") {
      payload = { path: path.trim() || "~" };
    } else if (kind === "read") {
      if (!path.trim()) {
        setNote({ tone: "bad", text: "Type the path of a file to read." });
        return;
      }
      payload = { path: path.trim() };
    }
    const targets = chosen === EVERYONE ? online.map((c) => c.id) : [chosen];
    if (!targets.length) {
      setNote({ tone: "bad", text: "No computer is online right now." });
      return;
    }
    setBusy(true);
    setNote(null);
    const rows = targets.map((computer_id) => ({
      owner_id: uid,
      computer_id,
      kind,
      input: payload,
      reason: reason.trim() || "A quick test from the Bridge website.",
    }));
    const { data, error } = await getSupabase().from("requests").insert(rows).select(REQUEST_COLUMNS);
    setBusy(false);
    if (error) {
      setNote({ tone: "bad", text: "Could not send it. Check that the computer is still yours and try again." });
      return;
    }
    for (const r of (data ?? []) as unknown as BridgeRequest[]) onSent(r);
    const who =
      targets.length > 1
        ? `${targets.length} computers`
        : (chosenComputer?.person ?? chosenComputer?.name ?? "the person there");
    setNote({ tone: "ok", text: `Sent. A popup is waiting for ${who}.` });
  }

  return (
    <section aria-labelledby="try-title" className={clsx(card, "p-5 sm:p-6")}>
      <h2 id="try-title" className="text-xl font-bold tracking-tight">
        Try it from here
      </h2>
      <p className="mt-1.5 text-[15px] leading-snug text-muted">
        Send a request to one of your computers. The person there sees the popup.
      </p>

      {computers.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-line-2 p-4 text-[15px] text-muted">
          Add a computer first. Then you can send it a request from here.
        </p>
      ) : (
        <form onSubmit={send} className="mt-5 space-y-4">
          <div>
            <label htmlFor="try-computer" className={fieldLabel}>
              Computer
            </label>
            <select
              id="try-computer"
              value={chosen}
              onChange={(e) => setTarget(e.target.value)}
              className={clsx(input, "appearance-auto pr-2")}
            >
              {computers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.person ? ` (${c.person})` : ""}
                  {isOnline(c, now) ? "" : ", offline"}
                </option>
              ))}
              {online.length > 1 ? <option value={EVERYONE}>Everyone online ({online.length})</option> : null}
            </select>
            {chosenOffline ? (
              <p className="mt-1.5 text-[13px] text-accent-ink">
                This computer is offline. A request it does not see within 3 minutes expires.
              </p>
            ) : null}
          </div>

          <fieldset>
            <legend className={fieldLabel}>What to ask</legend>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-paper-2 p-1">
              {KINDS.map((k) => (
                <label
                  key={k.kind}
                  className={clsx(
                    "flex h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink",
                    kind === k.kind ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink",
                  )}
                >
                  <input
                    type="radio"
                    name="try-kind"
                    value={k.kind}
                    checked={kind === k.kind}
                    onChange={() => setKind(k.kind)}
                    className="sr-only"
                  />
                  <KindIcon kind={k.kind} className="size-4" />
                  {k.label}
                </label>
              ))}
            </div>
          </fieldset>

          {kind === "run" ? (
            <>
              <div>
                <label htmlFor="try-command" className={fieldLabel}>
                  Command
                </label>
                <input
                  id="try-command"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="ls -la"
                  autoComplete="off"
                  spellCheck={false}
                  className={clsx(input, "font-mono text-[14px]")}
                />
              </div>
              <div>
                <label htmlFor="try-cwd" className={fieldLabel}>
                  Folder <span className="font-normal text-muted">(optional)</span>
                </label>
                <input
                  id="try-cwd"
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                  placeholder="~"
                  autoComplete="off"
                  spellCheck={false}
                  className={clsx(input, "font-mono text-[14px]")}
                />
              </div>
            </>
          ) : kind === "list" || kind === "read" ? (
            <div>
              <label htmlFor="try-path" className={fieldLabel}>
                {kind === "list" ? "Folder" : "File"}
              </label>
              <input
                id="try-path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder={kind === "list" ? "~/Desktop" : "~/notes.txt"}
                autoComplete="off"
                spellCheck={false}
                className={clsx(input, "font-mono text-[14px]")}
              />
            </div>
          ) : (
            <p className="text-sm text-muted">Takes one picture of the screen.</p>
          )}

          <div>
            <label htmlFor="try-reason" className={fieldLabel}>
              Reason
            </label>
            <input
              id="try-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              className={input}
              aria-describedby="try-reason-hint"
            />
            <p id="try-reason-hint" className="mt-1.5 text-[13px] text-muted">
              The person reads this in the popup.
            </p>
          </div>

          <button type="submit" disabled={busy} className={button("accent", "md", "w-full")}>
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
            Send request
          </button>
          {note ? (
            <p role="status" className={clsx("text-sm font-semibold", note.tone === "ok" ? "text-ok" : "text-bad")}>
              {note.text}
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
