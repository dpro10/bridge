import Link from "next/link";
import { Archive, ArrowRight, ArrowUpRight, KeyRound, Radio, ShieldCheck } from "lucide-react";
import { Logo } from "./_components/logo";
import { AuthNav } from "./_components/auth-nav";
import { ApprovalPopup, HeroScreen } from "./_components/approval-popup";
import { KindIcon } from "./_components/kind-icon";
import { PulseDot } from "./_components/status-chip";
import type { Kind } from "./_lib/types";

const SITE = "https://bridgeai-app.vercel.app";
const REPO = "https://github.com/dpro10/bridge";

const KINDS: { kind: Kind; title: string; text: string; tool: string }[] = [
  {
    kind: "run",
    title: "Run a command",
    text: "The output and exit code come back. Commands can run for up to 15 minutes.",
    tool: "run_command",
  },
  {
    kind: "read",
    title: "Read a file",
    text: "Text comes back inline. Other files up to 50 MB travel through private storage.",
    tool: "read_file",
  },
  {
    kind: "list",
    title: "List a folder",
    text: "Names, sizes and dates, folders first. Up to 500 entries at a time.",
    tool: "list_folder",
  },
  {
    kind: "write",
    title: "Write a file",
    text: "Text files only. It never replaces a file unless your AI says so.",
    tool: "write_file",
  },
  {
    kind: "screen",
    title: "Take a screenshot",
    text: "One picture of the screen, sized so your AI can read it.",
    tool: "screenshot",
  },
  {
    kind: "claude",
    title: "Hand off a whole job",
    text: "Claude Code on that computer does the task and reports each step. Up to an hour.",
    tool: "ask_claude",
  },
];

const SECRET_PLACES = [
  "~/.ssh",
  "~/.gnupg",
  "~/.aws",
  "~/.bridge",
  "~/.netrc",
  "~/.kube",
  "~/.config/gh",
  "~/.docker",
  "~/Library/Keychains",
  "browser profiles",
  "sudo",
  "security",
];

function StaticCode({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="label-caps mb-2 text-muted">{label}</p>
      <pre className="on-dark rounded-xl bg-night px-4 py-3.5 font-mono text-[13px] leading-relaxed text-snow [overflow-wrap:anywhere] whitespace-pre-wrap sm:text-sm">
        {children}
      </pre>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Logo />
        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
          <a href="#how" className="hidden rounded-lg px-3 py-2 text-[15px] font-medium text-ink-2 hover:text-ink md:block">
            How it works
          </a>
          <a href="#trust" className="hidden rounded-lg px-3 py-2 text-[15px] font-medium text-ink-2 hover:text-ink md:block">
            Trust
          </a>
          <a
            href={REPO}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1 rounded-lg px-3 py-2 text-[15px] font-medium text-ink-2 hover:text-ink sm:inline-flex"
          >
            GitHub
            <ArrowUpRight className="size-4" aria-hidden />
          </a>
          <span className="mx-1 hidden h-6 w-px bg-line-2 sm:block" aria-hidden />
          <AuthNav />
        </nav>
      </header>

      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 pt-8 pb-20 sm:px-8 lg:grid-cols-[1.02fr_1fr] lg:gap-14 lg:pt-14 lg:pb-28">
          <div className="motion-safe:animate-rise">
            <p className="label-caps text-accent-ink">For Claude Code and any MCP app</p>
            <h1 className="mt-5 font-display text-[44px] leading-[0.98] text-balance sm:text-6xl lg:text-[68px]">
              Your AI can reach another computer.
            </h1>
            <p className="mt-5 text-2xl leading-snug font-semibold tracking-tight text-ink-2 sm:text-[28px]">
              The person there approves every step.
            </p>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
              Bridge lets your AI read a file, list a folder, run a command, take a screenshot, or hand a whole job to
              Claude on someone else&apos;s computer. Each request shows up on their screen with your AI&apos;s reason,
              and nothing runs until they say yes.
            </p>
            <div className="mt-9">
              <AuthNav size="lg" />
            </div>
            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-ink-2">
              <li className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                One link adds a computer
              </li>
              <li className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                One command connects your AI
              </li>
              <li className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                Deny is always the default
              </li>
            </ul>
          </div>
          <div className="motion-safe:animate-rise [animation-delay:120ms]">
            <HeroScreen />
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-6 border-t border-line bg-card">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
            <p className="label-caps text-accent-ink">How it works</p>
            <h2 className="mt-4 max-w-3xl font-display text-4xl leading-[1.02] sm:text-5xl">
              Send a link. Connect your AI. Then just ask.
            </h2>

            <ol className="mt-14 divide-y divide-line border-y border-line">
              <li className="grid gap-6 py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
                <div className="flex gap-5">
                  <span className="pt-1.5 font-mono text-sm font-semibold text-accent-ink">01</span>
                  <div>
                    <h3 className="text-2xl font-bold tracking-tight">Add a computer</h3>
                    <p className="mt-3 text-[17px] leading-relaxed text-muted">
                      Make an invite on your dashboard, or ask your AI for one, and text the link to the person at
                      that computer. The link shows them three steps for their Mac, Windows or Linux computer, with
                      one line to paste. For a whole room, one room code lets many computers join.
                    </p>
                  </div>
                </div>
                <div className="space-y-4 self-center">
                  <StaticCode label="The link you send">{`${SITE}/j/K7QM-R4TX`}</StaticCode>
                  <StaticCode label="What they paste on a Mac or Linux">{`curl -fsSL ${SITE}/install.sh | sh -s K7QMR4TX`}</StaticCode>
                  <StaticCode label="Or on Windows, in PowerShell">{`$env:BRIDGE_CODE='K7QMR4TX'; irm ${SITE}/install.ps1 | iex`}</StaticCode>
                </div>
              </li>

              <li className="grid gap-6 py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
                <div className="flex gap-5">
                  <span className="pt-1.5 font-mono text-sm font-semibold text-accent-ink">02</span>
                  <div>
                    <h3 className="text-2xl font-bold tracking-tight">Connect your AI</h3>
                    <p className="mt-3 text-[17px] leading-relaxed text-muted">
                      Make a key on your dashboard and run one command. Claude Code gets Bridge&apos;s tools. Other
                      apps that take an MCP link can use that instead.
                    </p>
                  </div>
                </div>
                <div className="self-center">
                  <StaticCode label="Claude Code">
                    {`claude mcp add --transport http --scope user bridge ${SITE}/api/mcp --header "Authorization: Bearer brg_..."`}
                  </StaticCode>
                </div>
              </li>

              <li className="grid gap-6 py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
                <div className="flex gap-5">
                  <span className="pt-1.5 font-mono text-sm font-semibold text-accent-ink">03</span>
                  <div>
                    <h3 className="text-2xl font-bold tracking-tight">Ask</h3>
                    <p className="mt-3 text-[17px] leading-relaxed text-muted">
                      Ask in plain words. Your AI picks the right tool, writes a short reason, and waits for the
                      person to answer. Files, folders, commands, screenshots, or a whole job for Claude on that
                      computer.
                    </p>
                  </div>
                </div>
                <div className="space-y-3 self-center" aria-label="Example conversation">
                  <div className="ml-auto max-w-md rounded-2xl rounded-br-md bg-paper px-4 py-3 text-[15px] leading-snug">
                    Why does the build fail on Ana&apos;s laptop? Check the log there.
                  </div>
                  <div className="max-w-xl rounded-2xl rounded-bl-md border border-line bg-card px-4 py-3.5">
                    <p className="text-[15px] leading-snug text-ink-2">I will read the last lines of the build log on Ana&apos;s laptop.</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-paper-2 px-2 py-1 font-mono text-xs font-semibold">run_command</span>
                      <code className="rounded-md bg-night px-2 py-1 font-mono text-xs text-snow">tail -n 50 ~/site/build.log</code>
                    </div>
                    <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-accent-soft px-2.5 py-1 text-[13px] font-semibold text-accent-ink">
                      <PulseDot />
                      Waiting for Ana
                    </p>
                  </div>
                </div>
              </li>
            </ol>
          </div>
        </section>

        {/* What it can do */}
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="label-caps text-accent-ink">What your AI can ask for</p>
              <h2 className="mt-4 max-w-2xl font-display text-4xl leading-[1.02] sm:text-5xl">Six tools. Each one asks first.</h2>
            </div>
            <p className="max-w-sm text-[17px] leading-relaxed text-muted">
              To ask a whole room at once, your AI can send the same request to every online computer. Each person
              still answers their own popup.
            </p>
          </div>
          <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {KINDS.map((k) => (
              <li key={k.kind} className="flex flex-col bg-card p-6 sm:p-7">
                <span className="flex size-11 items-center justify-center rounded-xl bg-ink text-paper">
                  <KindIcon kind={k.kind} className="size-5" />
                </span>
                <h3 className="mt-5 text-xl font-bold tracking-tight">{k.title}</h3>
                <p className="mt-2 flex-1 text-[15px] leading-relaxed text-muted">{k.text}</p>
                <p className="mt-5 font-mono text-[13px] text-accent-ink">{k.tool}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Trust */}
        <section id="trust" className="on-dark scroll-mt-6 bg-night text-snow">
          <div className="mx-auto grid max-w-6xl gap-14 px-5 py-20 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:py-28">
            <div>
              <p className="label-caps text-glow">Trust</p>
              <h2 className="mt-4 font-display text-4xl leading-[1.02] sm:text-5xl">Rules that do not bend.</h2>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-fog">
                The person at the other computer stays in charge of it, every time.
              </p>
              <ol className="mt-12 space-y-9">
                {[
                  {
                    title: "They install it themselves.",
                    text: (
                      <>
                        The person pastes the line and can see Bridge running. There is no hidden mode, and it does
                        not start at login.
                      </>
                    ),
                  },
                  {
                    title: "Every request asks first.",
                    text: (
                      <>
                        A popup shows what your AI wants and why. Deny is the default button, and no answer in 2
                        minutes counts as Deny.
                      </>
                    ),
                  },
                  {
                    title: "Always allow stays on that computer.",
                    text: (
                      <>
                        It is saved only there. The server cannot turn it on, and{" "}
                        <code className="rounded bg-night-3 px-1.5 py-0.5 text-[0.92em] text-snow">bridge reset</code>{" "}
                        takes it back.
                      </>
                    ),
                  },
                  {
                    title: "Secret places always ask.",
                    text: (
                      <>
                        Keys, password stores and browser profiles get only Deny and Allow once, even after Always
                        allow. So do commands with <code className="rounded bg-night-3 px-1.5 py-0.5 text-[0.92em]">sudo</code>.
                      </>
                    ),
                  },
                ].map((rule, i) => (
                  <li key={rule.title} className="grid grid-cols-[2.5rem_1fr] gap-x-3">
                    <span className="font-mono text-sm font-semibold text-glow">0{i + 1}</span>
                    <div>
                      <h3 className="text-xl font-bold tracking-tight">{rule.title}</h3>
                      <p className="mt-2 text-[17px] leading-relaxed text-fog">{rule.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="flex flex-col justify-center gap-8">
              <ApprovalPopup
                secret
                asker="Sam's AI"
                action="wants to read a file"
                command="~/.ssh/id_ed25519"
                reason="Set up deploy access for the new server."
                countdown="1:47"
                className="mx-auto lg:mx-0"
              />
              <div>
                <p className="label-caps text-fog">Always asks, with only Deny and Allow once</p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {SECRET_PLACES.map((p) => (
                    <li
                      key={p}
                      className="rounded-md border border-night-line bg-night-2 px-2 py-1 font-mono text-[13px] text-snow"
                    >
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* How it travels */}
        <section className="border-b border-line bg-card">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
            <p className="label-caps text-accent-ink">How it travels</p>
            <h2 className="mt-4 max-w-3xl font-display text-4xl leading-[1.02] sm:text-5xl">
              Everything goes through Supabase.
            </h2>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">
              Your AI, the website and the helper never talk to each other directly. They meet in Supabase, where row
              level security decides who can see and change each request.
            </p>

            <ol className="mt-12 grid gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1.15fr_auto_1fr] lg:items-stretch">
              {[
                { title: "Your AI", text: "Claude Code, or any app that speaks MCP." },
                { title: "Bridge API", text: "Checks your key and writes the request." },
                { title: "Supabase", text: "Holds the request and carries it across.", hero: true },
                { title: "Their computer", text: "The helper shows the popup and writes the answer." },
              ].flatMap((step, i, all) => {
                const node = (
                  <li
                    key={step.title}
                    className={
                      step.hero
                        ? "rounded-2xl border-2 border-accent bg-accent-soft p-5"
                        : "rounded-2xl border border-line bg-paper p-5"
                    }
                  >
                    <p className="font-mono text-xs font-semibold text-muted">0{i + 1}</p>
                    <p className="mt-2 text-lg font-bold tracking-tight">{step.title}</p>
                    <p className="mt-1 text-[15px] leading-snug text-muted">{step.text}</p>
                  </li>
                );
                if (i === all.length - 1) return [node];
                return [
                  node,
                  <li key={`${step.title}-arrow`} aria-hidden className="flex items-center justify-center text-line-2">
                    <ArrowRight className="size-5 rotate-90 lg:rotate-0" />
                  </li>,
                ];
              })}
            </ol>

            <ul className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: ShieldCheck,
                  title: "Postgres with row level security",
                  text: "A computer sees only the requests sent to it, and can only fill in the answer.",
                },
                {
                  icon: Radio,
                  title: "Realtime",
                  text: "A request reaches the helper the moment it is made, and the answer comes straight back.",
                },
                {
                  icon: Archive,
                  title: "Storage",
                  text: "Screenshots and files move through a private bucket, one folder per request, and are deleted after 24 hours.",
                },
                {
                  icon: KeyRound,
                  title: "Auth",
                  text: "Each computer signs in as its own user. Remove it, and its sign-in is deleted at once.",
                },
              ].map((f) => (
                <li key={f.title}>
                  <f.icon className="size-5 text-accent-ink" aria-hidden />
                  <h3 className="mt-3 text-[17px] font-bold tracking-tight">{f.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{f.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Closing */}
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
          <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-end">
            <div>
              <h2 className="font-display text-5xl leading-[0.98] sm:text-6xl lg:text-7xl">
                Your AI asks.
                <span className="block text-accent-ink">They decide.</span>
              </h2>
              <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted">
                Make an account, add a computer, and connect your AI. It takes two pasted lines.
              </p>
            </div>
            <AuthNav size="lg" />
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-[15px] sm:px-8">
          <Logo className="scale-90 origin-left" />
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-ink-2">
            <a href={REPO} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded hover:text-ink">
              Source on GitHub
              <ArrowUpRight className="size-4" aria-hidden />
            </a>
            <Link href="/login" className="rounded hover:text-ink">
              Sign in
            </Link>
            <Link href="/signup" className="rounded hover:text-ink">
              Sign up
            </Link>
          </div>
        </div>
      </footer>
    </>
  );
}
