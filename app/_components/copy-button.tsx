"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import clsx from "clsx";

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers or a page without clipboard permission.
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export function CopyButton({
  text,
  label = "Copy",
  what,
  tone = "light",
  className,
}: {
  text: string;
  label?: string;
  // Read by screen readers: "Copy the install line".
  what?: string;
  tone?: "light" | "dark";
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function onClick() {
    const ok = await writeClipboard(text);
    setState(ok ? "copied" : "failed");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1800);
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={what ? `${label} ${what}` : label}
      className={clsx(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors",
        tone === "dark"
          ? "bg-night-3 text-snow hover:bg-[#26262a] on-dark"
          : "border border-line-2 bg-card text-ink hover:border-ink",
        state === "copied" && (tone === "dark" ? "text-mint" : "border-ok text-ok"),
        className,
      )}
    >
      {state === "copied" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      <span>{state === "copied" ? "Copied" : state === "failed" ? "Select and copy" : label}</span>
      <span className="sr-only" aria-live="polite">
        {state === "copied" ? "Copied to the clipboard" : ""}
      </span>
    </button>
  );
}

// A command on a dark strip with a copy button. Long lines wrap instead of hiding.
export function CodeLine({
  text,
  display,
  what,
  className,
  size = "md",
}: {
  text: string;
  display?: React.ReactNode;
  what?: string;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      className={clsx(
        "on-dark flex items-start gap-3 rounded-xl bg-night py-2.5 pr-2.5 pl-4 text-snow",
        className,
      )}
    >
      <code
        className={clsx(
          "min-w-0 flex-1 py-1.5 font-mono leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap",
          size === "sm" ? "text-[13px]" : "text-sm",
        )}
      >
        {display ?? text}
      </code>
      <CopyButton text={text} what={what} tone="dark" />
    </div>
  );
}
