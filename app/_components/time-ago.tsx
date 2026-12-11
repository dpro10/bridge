"use client";

import { useNow } from "../_lib/use-now";
import { formatDuration, ms, timeAgo, timeLeft } from "../_lib/format";

export function TimeAgo({ ts, className, prefix }: { ts: string | null | undefined; className?: string; prefix?: string }) {
  const now = useNow(1000);
  const t = ms(ts);
  return (
    <time
      dateTime={ts ?? undefined}
      title={t ? new Date(t).toLocaleString() : undefined}
      className={className}
      suppressHydrationWarning
    >
      {prefix}
      {timeAgo(ts, now)}
    </time>
  );
}

export function Since({ ts, className }: { ts: string | null | undefined; className?: string }) {
  const now = useNow(1000);
  const t = ms(ts);
  return <span className={className}>{t ? formatDuration(now - t) : ""}</span>;
}

export function TimeLeft({ ts, className }: { ts: string; className?: string }) {
  const now = useNow(1000);
  return <span className={className}>{timeLeft(ts, now)}</span>;
}
