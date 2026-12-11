import { Ban, Check, CircleAlert, Clock3, LoaderCircle } from "lucide-react";
import clsx from "clsx";
import type { Status } from "../_lib/types";

export function PulseDot({ className }: { className?: string }) {
  return (
    <span className={clsx("relative inline-flex size-2.5 shrink-0", className)} aria-hidden>
      <span className="absolute inset-0 rounded-full bg-accent motion-safe:animate-ripple" />
      <span className="relative inline-flex size-2.5 rounded-full bg-accent motion-safe:animate-breathe" />
    </span>
  );
}

export function StatusChip({
  status,
  person,
  className,
}: {
  status: Status;
  person?: string | null;
  className?: string;
}) {
  const base =
    "inline-flex h-7 max-w-full items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold whitespace-nowrap";
  switch (status) {
    case "waiting":
      return (
        <span className={clsx(base, "bg-accent-soft text-accent-ink", className)}>
          <PulseDot />
          <span className="truncate">{person ? `Waiting for ${person}` : "Waiting for approval"}</span>
        </span>
      );
    case "running":
      return (
        <span className={clsx(base, "bg-ink text-paper", className)}>
          <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden />
          Running
        </span>
      );
    case "done":
      return (
        <span className={clsx(base, "bg-ok-soft text-ok", className)}>
          <Check className="size-3.5" aria-hidden strokeWidth={3} />
          Done
        </span>
      );
    case "failed":
      return (
        <span className={clsx(base, "bg-bad-soft text-bad", className)}>
          <CircleAlert className="size-3.5" aria-hidden />
          Failed
        </span>
      );
    case "denied":
      return (
        <span className={clsx(base, "bg-bad-soft text-bad", className)}>
          <Ban className="size-3.5" aria-hidden />
          Denied
        </span>
      );
    case "expired":
    default:
      return (
        <span className={clsx(base, "bg-paper-2 text-muted", className)}>
          <Clock3 className="size-3.5" aria-hidden />
          Expired
        </span>
      );
  }
}
