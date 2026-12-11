import { Suspense } from "react";
import type { Metadata } from "next";
import { LiveSkeleton, LiveView } from "./live-view";

export const metadata: Metadata = {
  title: "Live",
};

export default function LivePage() {
  return (
    <Suspense fallback={<LiveSkeleton />}>
      <LiveView />
    </Suspense>
  );
}
