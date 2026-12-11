import { Bot, FilePenLine, FileText, FolderOpen, Monitor, SquareTerminal, type LucideIcon } from "lucide-react";
import type { Kind } from "../_lib/types";

export const KIND_ICON: Record<Kind, LucideIcon> = {
  run: SquareTerminal,
  read: FileText,
  list: FolderOpen,
  write: FilePenLine,
  screen: Monitor,
  claude: Bot,
};

export function KindIcon({ kind, className }: { kind: Kind; className?: string }) {
  const Icon = KIND_ICON[kind] ?? SquareTerminal;
  return <Icon className={className} aria-hidden />;
}
