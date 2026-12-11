import { Logo } from "./logo";
import { ApprovalPopup } from "./approval-popup";

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-dvh flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <Logo />
        <main id="main" className="flex flex-1 items-center py-12">
          <div className="w-full max-w-[420px] motion-safe:animate-rise">
            <h1 className="font-display text-4xl leading-[1.02] sm:text-[44px]">{title}</h1>
            <p className="mt-3 text-[17px] leading-relaxed text-muted">{subtitle}</p>
            <div className="mt-9">{children}</div>
          </div>
        </main>
      </div>
      <aside
        aria-hidden
        className="on-dark relative hidden overflow-hidden bg-night lg:flex lg:flex-col lg:items-center lg:justify-center lg:p-12"
      >
        <div className="absolute inset-0 [background-image:radial-gradient(rgba(255,255,255,0.08)_1px,transparent_1px)] [background-size:22px_22px]" />
        <div className="absolute -right-24 -bottom-24 size-96 rounded-full bg-glow/15 blur-3xl" />
        <div className="relative w-full max-w-[440px]">
          <ApprovalPopup
            asker="Your AI"
            action="wants to take a screenshot"
            command="screenshot"
            detail="of the main screen"
            reason="See the error on the screen so I can explain the fix."
          />
          <p className="mt-8 text-center text-lg leading-snug text-snow">
            Your AI asks. <span className="text-glow">They decide.</span>
          </p>
        </div>
      </aside>
    </div>
  );
}
