// Shapes of the rows the website reads. See docs/contract.md and supabase/migrations/001_bridge.sql.

export type Kind = "run" | "read" | "list" | "write" | "screen" | "claude";
export type Status = "waiting" | "running" | "done" | "failed" | "denied" | "expired";
export type Approval = "once" | "always" | "auto" | "denied";

export interface Owner {
  id: string;
  name: string;
}

export interface Computer {
  id: string;
  name: string;
  person: string | null;
  platform: string | null;
  home_dir: string | null;
  version: string | null;
  created_at: string;
  last_seen_at: string | null;
}

export interface BridgeRequest {
  id: string;
  owner_id: string;
  computer_id: string;
  kind: Kind;
  input: Record<string, unknown>;
  reason: string;
  status: Status;
  approval: Approval | null;
  result: Record<string, unknown> | null;
  progress: string[];
  error: string | null;
  created_at: string;
  decided_at: string | null;
  finished_at: string | null;
}

export interface ApiKeyRow {
  id: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

// A normal invite has max_uses = 1. A room code lets many computers join; used_at is set
// only when it is full.
export interface InviteRow {
  code: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  max_uses: number;
  uses: number;
}

export const INVITE_COLUMNS = "code,created_at,expires_at,used_at,max_uses,uses";

// Results, per kind (all optional because they come from another computer).
export interface RunResult {
  exit_code?: number | null;
  signal?: string | null;
  output?: string;
  truncated?: boolean;
  seconds?: number;
  cwd?: string;
}

export interface ListEntry {
  name: string;
  type: "file" | "folder" | "link" | "other";
  size?: number | null;
  modified?: string | number | null;
}

export interface ListResult {
  path?: string;
  entries?: ListEntry[];
  total?: number;
  truncated?: boolean;
}

export interface ReadResult {
  path?: string;
  name?: string;
  size?: number;
  mime?: string;
  text?: string;
  storage_path?: string;
  file_deleted?: boolean;
}

export interface WriteResult {
  path?: string;
  bytes?: number;
  created?: boolean;
}

export interface ScreenResult {
  storage_path?: string;
  mime?: string;
  width?: number;
  height?: number;
  size?: number;
  file_deleted?: boolean;
}

export interface ClaudeResult {
  output?: string;
  seconds?: number;
  turns?: number;
  cost_usd?: number;
  session_id?: string;
}

export const REQUEST_COLUMNS =
  "id,owner_id,computer_id,kind,input,reason,status,approval,result,progress,error,created_at,decided_at,finished_at";

export const COMPUTER_COLUMNS = "id,name,person,platform,home_dir,version,created_at,last_seen_at";
