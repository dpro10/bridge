# How the pieces talk

Bridge has three pieces. They never talk to each other directly. Everything goes through Supabase.

```
 Your AI (Claude Code, Claude desktop, any MCP client)
     |  MCP over HTTPS, Bearer brg_... key
     v
 Website + API on Vercel  (https://bridgeai-app.vercel.app)
     |  inserts a row in `requests`, waits for the answer
     v
 Supabase  (Postgres + row level security, Realtime, Storage, Auth)
     ^  Realtime delivers the new row to the helper; the helper writes the answer back
     |
 Helper on the other computer  (`bridge`, one binary, the person can see it running)
     shows a popup: Deny / Allow once / Always allow
```

- Site: `https://bridgeai-app.vercel.app`. Every push to `main` deploys it.
- Supabase URL: `https://tmlntucjubmafblcdats.supabase.co`
- Publishable key (public by design, safe in the browser and the helper): `sb_publishable_96D3qjvLB-yFoKIxFwEgbw_IQmijoSx`
- The secret key lives only in `.env.local` and on Vercel as `SUPABASE_SECRET_KEY`. Never print it, never put it in the helper or the browser.

## Tables

See `supabase/migrations/001_bridge.sql`. In short:

| Table | What it holds | Who can read it |
|---|---|---|
| `owners` | people whose AI asks (one per website account) | the owner |
| `api_keys` | sha256 of each `brg_...` key, plus its last 4 characters | the owner (hint only) |
| `invites` | one-time 8-character codes, 24 hours | the owner |
| `computers` | joined computers; each signs in as its own auth user (`device_user`) | the owner, and the computer itself |
| `requests` | every request and its answer | the owner, and the computer it is for |

A computer can update only `status, approval, result, progress, error, decided_at, finished_at` on its own requests, and only `name, platform, home_dir, version, last_seen_at` on itself.

Owner RPCs (website, signed in): `create_invite()` returns a code, `create_api_key()` returns the key once, `remove_computer(target uuid)`.

Online means `last_seen_at` is less than 45 seconds old. The helper writes it every 15 seconds.

## A request's life

```
waiting --(person clicks Allow once / Always allow, or already trusted)--> running --> done | failed
waiting --(person clicks Deny, or the popup waits 2 minutes)-----------> denied
waiting --(the helper first sees it more than 3 minutes after it was made)--> expired
```

`approval` is `once`, `always` (they clicked Always allow on this one), `auto` (already trusted, no popup), or `denied`.

While running, the helper may write short live lines to `progress` (a JSON array of strings, newest last, at most 40, at most once a second).

## Request kinds

Paths: `~` means the home folder; a relative path starts from the home folder.

| kind | input | result |
|---|---|---|
| `run` | `{command, cwd?, timeout?}` timeout in seconds, default 120, max 900 | `{exit_code, signal?, output, truncated, seconds, cwd}` output = stdout and stderr together, last 60,000 characters |
| `read` | `{path}` | `{path, name, size, mime, text?, storage_path?}` text inline when it is text and at most 200,000 bytes, otherwise uploaded; max 50 MB |
| `list` | `{path}` | `{path, entries: [{name, type: file/folder/link/other, size, modified}], total, truncated}` at most 500 entries, folders first |
| `write` | `{path, content, overwrite?}` text only | `{path, bytes, created}` refuses to replace a file unless overwrite is true |
| `screen` | `{}` | `{storage_path, mime, width, height, size}` long side at most 1568 px |
| `claude` | `{task, cwd?, timeout?}` timeout default 900, max 3600 | `{output, seconds, turns?, cost_usd?, session_id?}` Claude Code on that computer does the whole job; `progress` shows each step |

`storage_path` is the object key inside the private `transfers` bucket: `<request id>/<file name>`. The helper uploads there; the owner (website) and the MCP server read it.

## Join

`POST /api/join` with JSON `{code, name, person?, platform, home_dir, version}`.

- 200: `{computer_id, email, password, owner_name, supabase_url, supabase_key}`. The helper saves this in `~/.bridge/computer.json` (mode 600) and signs in with the email and password from then on.
- 400 / 404 / 410: `{error}` with a sentence a person can read (bad code, used, expired).

Codes are 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Show them as `ABCD-EFGH`; the API ignores dashes, spaces and case.

### Room codes

A room code is an invite many computers can use (`invites.max_uses` up to 500, `uses` counts joins, `used_at` is set only when it is full). Owners make one with the RPC `create_room_code(max_uses, hours)` (default 50 computers, 4 hours) or the MCP tool `add_computer` with `people`. Claiming a use is one database statement (`claim_invite`), so a full or expired code never works. `invites` is in the Realtime publication so the website can show "N joined" live.

## Install lines (what the owner sends the other person)

- Mac or Linux: `curl -fsSL https://bridgeai-app.vercel.app/install.sh | sh -s CODE`
- Windows (PowerShell): `$env:BRIDGE_CODE='CODE'; irm https://bridgeai-app.vercel.app/install.ps1 | iex`

The scripts download a ready-made binary (no Node needed) from the public `downloads` bucket:
`bridge-mac-arm64.gz`, `bridge-mac-x64.gz`, `bridge-linux-x64.gz`, `bridge-linux-arm64.gz`, `bridge-windows-x64.zip`, plus `bridge.mjs` (Node 22+ fallback) and `version.json` (`{"version": "..."}`).
They install to `~/.bridge/bin/bridge` and run `bridge join CODE`.

## MCP

`POST /api/mcp`, Streamable HTTP, JSON responses. Auth: `Authorization: Bearer brg_...`, or `?key=brg_...` for clients that cannot set headers.

Tools: `list_computers`, `add_computer`, `run_command`, `read_file`, `list_folder`, `write_file`, `screenshot`, `ask_claude`, `check_request`.

`computer: "everyone"` sends `run_command`, `read_file`, `list_folder` or `screenshot` to every online computer at once: one request row per computer, inserted together. Each person still answers their own popup.

Add to Claude Code:

```
claude mcp add --transport http --scope user bridge https://bridgeai-app.vercel.app/api/mcp --header "Authorization: Bearer brg_..."
```

## Rules that do not bend

1. The person installs the helper themselves and can see it running. No hidden mode, no start at login.
2. Every request shows a popup unless that person chose Always allow on that computer. Deny is the default button.
3. Always allow is stored only on that computer (`~/.bridge/computer.json`). `bridge reset` takes it back. The server cannot turn it on.
4. Secret places always ask, with only Deny and Allow once: `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.bridge`, `~/.netrc`, `~/.kube`, `~/.config/gh`, `~/.docker`, `~/Library/Keychains`, browser profile folders, and commands with `sudo` or the macOS `security` tool.
