import { Suspense } from "react";
import type { Metadata } from "next";
import { admin, SITE } from "@/lib/server/admin";
import { Logo } from "../../_components/logo";
import { JoinSteps } from "./join-steps";

// The link an owner sends instead of a command: bridgeai-app.vercel.app/j/ABCD-EFGH
// It checks the code, says who sent it, and shows the steps for the visitor's computer.

export const metadata: Metadata = {
  title: "Join Bridge",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ code: string }> };

export default function JoinPage({ params }: Props) {
  return (
    <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
      <Logo />
      <main id="main" className="flex flex-1 justify-center py-10 sm:py-16">
        <div className="w-full max-w-[640px]">
          <Suspense fallback={<Loading />}>
            <Invite params={params} />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function Loading() {
  return (
    <div aria-busy="true" className="space-y-4">
      <div className="h-12 w-3/4 animate-pulse rounded-xl bg-paper-2" />
      <div className="h-5 w-full animate-pulse rounded-lg bg-paper-2" />
      <div className="h-40 w-full animate-pulse rounded-2xl bg-paper-2" />
    </div>
  );
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <div className="motion-safe:animate-rise">
      <h1 className="font-display text-4xl leading-[1.05] sm:text-[44px]">{title}</h1>
      <p className="mt-4 text-[17px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

type Found =
  | { state: "bad" | "expired" | "used" | "full" }
  | { state: "ok"; ownerName: string; code: string; room: boolean; hoursLeft: number };

// Looks up the code with the server key: the visitor is not signed in, and only the owner's name is shown.
async function loadInvite(raw: string): Promise<Found> {
  const code = decodeURIComponent(raw).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 8) return { state: "bad" };
  const db = admin();
  const { data: invite } = await db
    .from("invites")
    .select("owner_id, uses, max_uses, expires_at")
    .eq("code", code)
    .maybeSingle();
  if (!invite) return { state: "bad" };
  const msLeft = Date.parse(invite.expires_at) - Date.now();
  if (msLeft <= 0) return { state: "expired" };
  if (invite.uses >= invite.max_uses) return { state: invite.max_uses > 1 ? "full" : "used" };
  const { data: owner } = await db.from("owners").select("name").eq("id", invite.owner_id).maybeSingle();
  return {
    state: "ok",
    ownerName: owner?.name ?? "Someone",
    code: `${code.slice(0, 4)}-${code.slice(4)}`,
    room: invite.max_uses > 1,
    hoursLeft: Math.max(1, Math.round(msLeft / 3_600_000)),
  };
}

async function Invite({ params }: Props) {
  const { code } = await params;
  const found = await loadInvite(code);
  switch (found.state) {
    case "bad":
      return <Problem title="This link does not work" text="Check the link with the person who sent it, or ask them for a new one." />;
    case "expired":
      return <Problem title="This invite expired" text="Invites work for a limited time. Ask the person who sent it for a new one." />;
    case "full":
      return <Problem title="This room code is full" text="Ask the person who sent it for a new one." />;
    case "used":
      return (
        <Problem
          title="This invite was already used"
          text="Each invite adds one computer. If this computer already joined, it is ready. Otherwise ask for a new invite."
        />
      );
  }
  return <JoinSteps ownerName={found.ownerName} code={found.code} site={SITE} room={found.room} hoursLeft={found.hoursLeft} />;
}
