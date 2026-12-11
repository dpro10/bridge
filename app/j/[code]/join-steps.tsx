"use client";

import { useState, useSyncExternalStore } from "react";
import clsx from "clsx";
import { CodeLine, CopyButton } from "../../_components/copy-button";
import { button } from "../../_components/ui";

type System = "mac" | "windows" | "linux";

function detect(): System | "phone" {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return "phone";
  if (/Mac/i.test(ua)) return navigator.maxTouchPoints > 1 ? "phone" : "mac";
  if (/Win/i.test(ua)) return "windows";
  if (/Linux|X11|CrOS/i.test(ua)) return "linux";
  return "mac";
}

const noSubscribe = () => () => {};

const NAMES: Record<System, string> = {
  mac: "Mac",
  windows: "Windows",
  linux: "Linux",
};

// Signed with Developer ID and notarized by Apple.
const MAC_APP =
  "https://tmlntucjubmafblcdats.supabase.co/storage/v1/object/public/downloads/Bridge-mac.zip";

export function JoinSteps({
  ownerName,
  code,
  site,
  room,
  hoursLeft,
}: {
  ownerName: string;
  code: string;
  site: string;
  room: boolean;
  hoursLeft: number;
}) {
  // The visitor's computer, read once in the browser (null while rendering on the server).
  const device = useSyncExternalStore(noSubscribe, detect, () => null);
  const [choice, setSystem] = useState<System | null>(null);
  const [terminal, setTerminal] = useState(false);
  const system: System =
    choice ?? (device && device !== "phone" ? device : "mac");

  const plain = code.replace(/-/g, "");
  const line =
    system === "windows"
      ? `$env:BRIDGE_CODE='${plain}'; irm ${site}/install.ps1 | iex`
      : `curl -fsSL ${site}/install.sh | sh -s ${plain}`;
  const link = `${site}/j/${code}`;

  const open =
    system === "mac"
      ? {
          title: "Open Terminal",
          text: "Press Command and Space together, type Terminal, then press Return.",
        }
      : system === "windows"
        ? {
            title: "Open PowerShell",
            text: "Press the Windows key, type PowerShell, then press Enter.",
          }
        : {
            title: "Open a terminal",
            text: "Most Linux desktops open one with Ctrl, Alt and T together.",
          };
  const enter = system === "mac" ? "Return" : "Enter";

  return (
    <div className="motion-safe:animate-rise">
      <p className="text-sm font-semibold tracking-wide text-accent-ink uppercase">
        {room ? "Room code" : "Invite"} {code}
      </p>
      <h1 className="mt-2 font-display text-4xl leading-[1.05] sm:text-[48px]">
        {ownerName} invited this computer to Bridge
      </h1>
      <p className="mt-4 text-[17px] leading-relaxed text-muted">
        Bridge lets {ownerName}&apos;s AI ask this computer for files, folders,
        commands and screenshots. A popup asks you first, every time, and you
        decide.
      </p>

      {device === "phone" ? (
        <div className="mt-8 rounded-2xl border border-line bg-card p-5 sm:p-6">
          <h2 className="text-lg font-bold">
            Open this link on the computer you want to add
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">
            Bridge runs on a Mac, Windows or Linux computer. Send yourself this
            link and open it there.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <code className="rounded-lg bg-paper-2 px-3 py-2 font-mono text-sm break-all">
              {link}
            </code>
            <CopyButton text={link} label="Copy link" what="the invite link" />
          </div>
        </div>
      ) : (
        <div
          className={clsx(
            "mt-8 rounded-2xl border border-line bg-card p-5 sm:p-7",
            device === null && "opacity-0",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">
              Three steps on{" "}
              {system === device ? "this" : system === "mac" ? "a" : ""}{" "}
              {NAMES[system]}
            </h2>
            <div
              role="tablist"
              aria-label="Choose your computer"
              className="flex rounded-xl bg-paper-2 p-1 text-sm"
            >
              {(Object.keys(NAMES) as System[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={system === s}
                  onClick={() => setSystem(s)}
                  className={clsx(
                    "rounded-lg px-3 py-1.5 font-semibold transition-colors",
                    system === s
                      ? "bg-card text-ink shadow-sm"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {NAMES[s]}
                </button>
              ))}
            </div>
          </div>

          {system === "mac" && !terminal ? (
            <>
              <ol className="mt-6 space-y-6">
                <li className="flex gap-4">
                  <Step n={1} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">Download Bridge for Mac</p>
                    <p className="mt-1 text-[15px] leading-relaxed text-muted">
                      Signed and checked by Apple. About 50 MB.
                    </p>
                    <a
                      href={MAC_APP}
                      className={button("accent", "md", "mt-3")}
                    >
                      Download Bridge
                    </a>
                  </div>
                </li>
                <li className="flex gap-4">
                  <Step n={2} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      Open Bridge and enter this code
                    </p>
                    <p className="mt-1 text-[15px] leading-relaxed text-muted">
                      Open Bridge from your Downloads folder. If your Mac asks
                      whether to open an app from the internet, click Open. Then
                      type the code, or click Join in Bridge.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <code className="rounded-lg bg-paper-2 px-4 py-2 font-mono text-2xl font-semibold tracking-[0.15em]">
                        {code}
                      </code>
                      <CopyButton
                        text={code}
                        label="Copy code"
                        what="the code"
                      />
                      <a
                        href={`bridge://join/${code}`}
                        className={button("outline", "sm")}
                      >
                        Join in Bridge
                      </a>
                    </div>
                  </div>
                </li>
                <li className="flex gap-4">
                  <Step n={3} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">Leave Bridge open</p>
                    <p className="mt-1 text-[15px] leading-relaxed text-muted">
                      Bridge is on while its window is open. Click Turn off any
                      time. The first time it takes a screenshot, your Mac may
                      ask to let Bridge record the screen.
                    </p>
                  </div>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setTerminal(true)}
                className="mt-6 text-sm font-semibold text-muted underline underline-offset-4 hover:text-ink"
              >
                Rather use Terminal? Paste one line instead.
              </button>
            </>
          ) : (
            <ol className="mt-6 space-y-6">
              <li className="flex gap-4">
                <Step n={1} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{open.title}</p>
                  <p className="mt-1 text-[15px] leading-relaxed text-muted">
                    {open.text}
                  </p>
                </div>
              </li>
              <li className="flex gap-4">
                <Step n={2} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    Copy this line, paste it there, and press {enter}
                  </p>
                  <div className="mt-3">
                    <CodeLine
                      key={system}
                      text={line}
                      what={`the ${NAMES[system]} line`}
                    />
                  </div>
                </div>
              </li>
              <li className="flex gap-4">
                <Step n={3} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Leave that window open</p>
                  <p className="mt-1 text-[15px] leading-relaxed text-muted">
                    Bridge is on while the window is open. Close it any time to
                    turn Bridge off.
                    {system === "mac"
                      ? " The first time it takes a screenshot, your Mac may ask to let Terminal record the screen."
                      : null}
                  </p>
                </div>
              </li>
            </ol>
          )}
        </div>
      )}

      <div className="mt-6 grid gap-3 text-[15px] leading-relaxed sm:grid-cols-3">
        <Pledge title="You decide each time">
          Deny is the default button. A popup nobody answers is denied.
        </Pledge>
        <Pledge title="Always allow is yours">
          It is saved only on this computer, and you can take it back.
        </Pledge>
        <Pledge title="Secrets always ask">
          Passwords, keys and browser data never go through without a click.
        </Pledge>
      </div>

      <p className="mt-6 text-sm text-muted">
        This {room ? "room code" : "invite"} works for about {hoursLeft} more
        hour{hoursLeft === 1 ? "" : "s"}.
      </p>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-full bg-ink font-semibold text-paper tabular-nums"
    >
      {n}
    </span>
  );
}

function Pledge({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-muted">{children}</p>
    </div>
  );
}
