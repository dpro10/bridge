import { Lock } from "lucide-react";
import clsx from "clsx";
import { Mark } from "./logo";

// A picture of the popup the person at the other computer sees. It is an illustration,
// so screen readers get one sentence instead of fake buttons.
export function ApprovalPopup({
  asker,
  action,
  command,
  detail,
  reason,
  secret = false,
  countdown = "1:54",
  className,
}: {
  asker: string;
  action: string;
  command: string;
  detail?: string;
  reason: string;
  secret?: boolean;
  countdown?: string;
  className?: string;
}) {
  const summary = secret
    ? `A Bridge popup: ${asker} ${action}: ${command}. Reason: ${reason}. Buttons: Deny, which is selected, and Allow once. Always allow is not offered for secret places.`
    : `A Bridge popup: ${asker} ${action}: ${command}. Reason: ${reason}. Buttons: Deny, which is selected, Allow once, and Always allow.`;

  return (
    <div
      role="img"
      aria-label={summary}
      className={clsx(
        "w-full max-w-[440px] overflow-hidden rounded-2xl border border-black/5 bg-card text-ink shadow-[0_1px_0_rgba(255,255,255,0.6)_inset,0_30px_60px_-20px_rgba(0,0,0,0.55),0_12px_24px_-12px_rgba(0,0,0,0.35)]",
        className,
      )}
    >
      <div aria-hidden className="flex items-center justify-between border-b border-line bg-paper px-4 py-2.5">
        <span className="inline-flex items-center gap-2 text-[13px] font-semibold">
          <Mark className="size-5" />
          Bridge
        </span>
        <span className="font-mono text-xs text-muted">Denied in {countdown} if no answer</span>
      </div>

      <div aria-hidden className="space-y-4 px-5 pt-4 pb-5">
        <p className="text-[17px] leading-snug">
          <span className="font-bold">{asker}</span> {action}
        </p>

        <div className="rounded-xl bg-night px-4 py-3 text-snow">
          <p className="font-mono text-[15px] leading-relaxed [overflow-wrap:anywhere]">
            <span className="select-none text-glow">{secret ? "read " : "$ "}</span>
            {command}
          </p>
          {detail ? <p className="mt-0.5 font-mono text-xs text-fog">{detail}</p> : null}
        </div>

        <div>
          <p className="label-caps text-muted">Why</p>
          <p className="mt-1 text-[15px] leading-snug text-ink-2">&ldquo;{reason}&rdquo;</p>
        </div>

        {secret ? (
          <p className="flex items-start gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[13px] leading-snug text-accent-ink">
            <Lock className="mt-0.5 size-3.5 shrink-0" />
            This is a secret place, so Bridge always asks here.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          <span className="inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-paper outline-2 outline-offset-2 outline-accent outline-solid">
            Deny
          </span>
          <span className="inline-flex h-10 items-center rounded-lg border border-line-2 px-4 text-sm font-semibold">
            Allow once
          </span>
          {secret ? null : (
            <span className="inline-flex h-10 items-center rounded-lg border border-line-2 px-4 text-sm font-semibold">
              Always allow
            </span>
          )}
        </div>
        <p className="text-[13px] leading-snug text-muted">
          {secret
            ? "Only Deny and Allow once. Deny is selected."
            : "Deny is selected. Always allow is saved on this computer only."}
        </p>
      </div>
    </div>
  );
}

// The hero picture: the other person's screen, Bridge running, a request arriving.
export function HeroScreen() {
  return (
    <div className="on-dark relative isolate overflow-hidden rounded-[28px] bg-night p-4 sm:p-6">
      <div
        aria-hidden
        className="absolute inset-0 -z-10 [background-image:radial-gradient(rgba(255,255,255,0.09)_1px,transparent_1px)] [background-size:20px_20px]"
      />
      <div
        aria-hidden
        className="absolute -top-24 -left-24 -z-10 size-72 rounded-full bg-glow/20 blur-3xl"
      />

      <div aria-hidden className="flex items-center justify-between gap-3 text-[13px]">
        <span className="font-mono text-fog">Ana&apos;s MacBook</span>
        <span className="inline-flex items-center gap-2 rounded-full border border-night-line bg-night-2 px-3 py-1 text-snow">
          <span className="size-2 rounded-full bg-mint shadow-[0_0_10px_2px_rgba(70,217,143,0.55)]" />
          Bridge is running
        </span>
      </div>

      <div aria-hidden className="relative mt-4 h-[92px]">
        <span className="absolute top-0 left-0 inline-flex items-center gap-2 rounded-full bg-glow px-3 py-1.5 text-[13px] font-bold text-night">
          Sam&apos;s AI
        </span>
        <svg width="300" height="92" viewBox="0 0 300 92" className="absolute top-3 left-14 overflow-visible" fill="none">
          <path
            id="hero-arc"
            d="M24 6 C 120 6, 214 10, 236 88"
            stroke="rgba(255,90,31,0.45)"
            strokeWidth="2"
            strokeDasharray="2 6"
            strokeLinecap="round"
          />
          <g className="motion-reduce:hidden">
            <circle r="5" fill="#ff5a1f">
              <animateMotion dur="2.8s" repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keyPoints="0;1" keySplines="0.45 0 0.2 1">
                <mpath href="#hero-arc" />
              </animateMotion>
              <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.12;0.8;1" dur="2.8s" repeatCount="indefinite" />
            </circle>
            <circle r="12" fill="#ff5a1f" opacity="0.18">
              <animateMotion dur="2.8s" repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keyPoints="0;1" keySplines="0.45 0 0.2 1">
                <mpath href="#hero-arc" />
              </animateMotion>
            </circle>
          </g>
        </svg>
      </div>

      <div className="relative flex justify-center pb-2">
        <ApprovalPopup
          asker="Sam's AI"
          action="wants to run a command"
          command="npm test"
          detail="in ~/projects/site"
          reason="Check that the tests pass before I open the pull request."
        />
      </div>
    </div>
  );
}
