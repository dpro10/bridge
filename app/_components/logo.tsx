import Link from "next/link";
import clsx from "clsx";

// Two computers joined by the arc a request travels along.
export function Mark({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  const square = tone === "dark" ? "#121212" : "#f4f2ed";
  const node = tone === "dark" ? "#f3f1ec" : "#121212";
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={clsx("shrink-0", className)}>
      <rect width="32" height="32" rx="8" fill={square} />
      <path
        d="M8.5 21.5C10 11.5 22 11.5 23.5 21.5"
        fill="none"
        stroke="#ff4f12"
        strokeWidth="2.9"
        strokeLinecap="round"
      />
      <circle cx="8.5" cy="21.5" r="2.7" fill={node} />
      <circle cx="23.5" cy="21.5" r="2.7" fill={node} />
    </svg>
  );
}

export function Logo({
  href = "/",
  tone = "dark",
  className,
}: {
  href?: string;
  tone?: "dark" | "light";
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={clsx("inline-flex items-center gap-2.5 rounded-lg", className)}
      aria-label="Bridge home"
    >
      <Mark className="size-8" tone={tone} />
      <span className={clsx("font-display text-[22px] leading-none", tone === "dark" ? "text-ink" : "text-snow")}>
        Bridge
      </span>
    </Link>
  );
}
