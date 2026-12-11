import { Suspense } from "react";
import type { Metadata } from "next";
import { Dashboard, DashboardSkeleton } from "./dashboard";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}
