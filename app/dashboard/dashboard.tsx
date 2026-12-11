"use client";

import { use } from "react";
import { browser } from "react-dom";
import { useRouter } from "next/navigation";
import { LogOut, Radio } from "lucide-react";
import { getSupabase } from "@/lib/supabase-browser";
import { useRequiredSession } from "../_lib/use-session";
import { useBridgeData } from "../_lib/use-bridge-data";
import { Logo } from "../_components/logo";
import { button } from "../_components/ui";
import { ComputersCard } from "./computers-card";
import { AddComputerCard } from "./add-computer-card";
import { ConnectAiCard } from "./connect-ai-card";
import { Feed } from "./feed";
import { TryItCard } from "./try-it-card";

// The big-screen /live page is not built yet; turn this on when it is.
const LIVE_VIEW_READY = false;

export function DashboardSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col" aria-busy="true">
      <div className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center px-5 sm:px-8">
          <Logo />
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-[1440px] gap-6 px-5 py-8 sm:px-8 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-56 animate-pulse rounded-2xl border border-line bg-card" />
        ))}
        <div className="h-96 animate-pulse rounded-2xl border border-line bg-card lg:col-span-3" />
      </div>
      <p className="sr-only">Loading your dashboard</p>
    </div>
  );
}

export function Dashboard() {
  use(browser("The dashboard reads your sign-in from this browser."));
  const router = useRouter();
  const session = useRequiredSession();
  const uid = session?.user.id ?? null;
  const data = useBridgeData(uid, { limit: 50 });

  if (!session || !uid || !data.loaded) return <DashboardSkeleton />;

  const name =
    data.owner?.name ?? (typeof session.user.user_metadata?.name === "string" ? session.user.user_metadata.name : null) ?? "You";

  async function signOut() {
    await getSupabase().auth.signOut();
    router.replace("/");
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-5 sm:gap-4 sm:px-8">
          <Logo href="/dashboard" />
          <span className="hidden h-6 w-px bg-line-2 sm:block" aria-hidden />
          <p className="hidden min-w-0 truncate text-[15px] font-semibold sm:block">{name}</p>
          <div className="ml-auto flex items-center gap-2">
            {LIVE_VIEW_READY ? (
              <a href="/live" target="_blank" rel="noreferrer" className={button("outline", "sm")}>
                <Radio className="size-4 text-accent-ink" aria-hidden />
                Live view
              </a>
            ) : null}
            <button type="button" onClick={signOut} className={button("ghost", "sm")}>
              <LogOut className="size-4" aria-hidden />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-5 py-8 sm:px-8">
        <h1 className="sr-only">Your Bridge dashboard</h1>
        {data.loadError ? (
          <p role="alert" className="mb-6 rounded-xl border border-bad/20 bg-bad-soft px-4 py-3 text-[15px] text-bad">
            Some of your data did not load. {data.loadError}
          </p>
        ) : null}

        <div className="grid items-start gap-6 lg:grid-cols-3">
          <ComputersCard computers={data.computers} onRemoved={data.dropComputer} />
          <AddComputerCard
            invites={data.invites}
            refreshInvites={data.refreshInvites}
            onComputerJoined={data.onComputerJoined}
          />
          <ConnectAiCard uid={uid} />
        </div>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <div className="lg:sticky lg:top-24">
            <TryItCard uid={uid} computers={data.computers} onSent={data.addRequest} />
          </div>
          <Feed requests={data.requests} computers={data.computers} connection={data.connection} />
        </div>
      </main>
    </div>
  );
}
