"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";
import clsx from "clsx";
import { useSignedUrl } from "../_lib/signed-url";

// A picture from the private transfers bucket, through a short-lived signed link.
export function SignedImage({
  path,
  alt,
  width,
  height,
  className,
  imgClassName,
  link = true,
}: {
  path: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  imgClassName?: string;
  link?: boolean;
}) {
  const { url, loading, failed } = useSignedUrl(path);
  const [broken, setBroken] = useState(false);
  const ratio = width && height ? `${width} / ${height}` : "16 / 10";

  if (failed || broken) {
    return (
      <div
        className={clsx(
          "flex items-center justify-center gap-2 rounded-xl border border-dashed border-line-2 bg-paper text-sm text-muted",
          className,
        )}
        style={{ aspectRatio: ratio }}
      >
        <ImageOff className="size-4" aria-hidden />
        Could not load the picture.
      </div>
    );
  }

  if (loading || !url) {
    return (
      <div
        className={clsx("animate-pulse rounded-xl bg-paper-2", className)}
        style={{ aspectRatio: ratio }}
        aria-label="Loading picture"
      />
    );
  }

  const img = (
    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed links from private storage
    <img
      src={url}
      alt={alt}
      width={width}
      height={height}
      onError={() => setBroken(true)}
      className={clsx("block h-auto w-full rounded-xl border border-line bg-night object-contain", imgClassName)}
      style={{ aspectRatio: ratio }}
    />
  );

  if (!link) return <div className={className}>{img}</div>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={clsx("block rounded-xl", className)} title="Open full size">
      {img}
    </a>
  );
}
