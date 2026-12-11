# Bridge

**Your AI can reach another computer. The person there approves every step.**

Bridge lets your AI (Claude Code, or any app that speaks MCP) ask someone else's computer for a file, a folder listing, a command, or a screenshot, or hand a whole job to Claude Code running on that computer. The person at that computer sees a popup for every request and decides: **Deny**, **Allow once**, or **Always allow**.

**Set up any computer without setting up your AI there.** Your Claude stays on your computer and Bridge does the work on theirs. You never install an AI, sign in, or share a password on someone else's machine, and every step needs their click.

Live at **https://bridgeai-app.vercel.app**

```
 Your AI (Claude Code, Claude desktop, any MCP client)
     |  MCP over HTTPS, with your Bridge key
     v
 Website + MCP server on Vercel
     |  writes the request as a row, waits for the answer
     v
 Supabase: Postgres + row level security, Realtime, Storage, Auth, Edge Functions, Cron
     ^  Realtime delivers the request to the helper; the helper writes the answer back
     |
 Helper on the other computer (one download, no setup)
     shows a popup: Deny / Allow once / Always allow
```

## What your AI can do

| Tool | What happens on the other computer |
|---|---|
| `list_computers` | See who joined and who is online right now |
| `add_computer` | Get a one-line invite to send someone (works once, for 24 hours), or a room code a whole room can use |
| `run_command` | Run a command and get its output |
| `read_file` | Get a copy of a file (text inline, images as images, anything else as a link) |
| `list_folder` | See what is in a folder |
| `write_file` | Save a text file (never replaces a file unless asked to) |
| `screenshot` | See the screen |
| `ask_claude` | Hand a whole job to Claude Code on that computer and watch each step |
| `check_request` | Follow up on a long job |

Any of `run_command`, `read_file`, `list_folder` and `screenshot` can go to **everyone** at once: "take a screenshot of every computer in the room". Each person still answers their own popup.

## Use it

1. Make an account at https://bridgeai-app.vercel.app and create a key.
2. Connect Claude Code:
   ```
   claude mcp add --transport http --scope user bridge https://bridgeai-app.vercel.app/api/mcp --header "Authorization: Bearer YOUR_BRIDGE_KEY"
   ```
3. Add a computer: click **Add a computer** (or ask Claude to), and send the line to the person. They paste it into Terminal:
   ```
   curl -fsSL https://bridgeai-app.vercel.app/install.sh | sh -s ABCD-EFGH
   ```
   On Windows, into PowerShell:
   ```
   $env:BRIDGE_CODE='ABCD-EFGH'; irm https://bridgeai-app.vercel.app/install.ps1 | iex
   ```
4. Ask Claude: "take a screenshot of Sam's laptop", "get the slides from Sam's Desktop", "set up this repo on Sam's laptop and run the tests".

## Trust rules

1. The person installs the helper themselves and can see it running. There is no hidden mode and nothing starts at login. Closing the window turns Bridge off.
2. Every request shows a popup unless that person chose **Always allow** on that computer. **Deny** is the default button, and a popup nobody answers is denied after 2 minutes.
3. Always allow is stored only on that computer. The server cannot turn it on. `bridge reset` takes it back.
4. Secret places always ask, with no Always allow button: SSH and cloud keys, the keychain, browser profiles, and commands that use `sudo`.
5. Files and screenshots sent through Bridge are deleted after 24 hours.

## How Supabase is used

- **Postgres with row level security.** Each joined computer signs in as its own user. It can read only its own requests and can fill in only the answer columns (column-level grants), so it cannot change what was asked. Owners see only their own computers, keys and requests.
- **Auth.** Website accounts, plus one sign-in per computer made when it joins with a one-time code.
- **Realtime.** New requests reach the helper in about 0.1 to 0.4 seconds; answers and progress stream to the website.
- **Storage.** A private bucket with one folder per request (only that computer can upload there, only the owner can read it), and a public bucket for the helper downloads.
- **Edge Functions, Cron and pg_net.** Every 30 minutes Cron calls the `cleanup` function, which deletes files older than 24 hours.
- **Database functions.** Keys are made inside Postgres and only their SHA-256 hash is stored.

## Repo

| Path | What it is |
|---|---|
| `app/api/mcp` | The MCP server your AI talks to |
| `app/api/join`, `app/api/signup` | Joining a computer with a code, making an account |
| `supabase/migrations` | Tables, row level security, storage, cron |
| `supabase/functions/cleanup` | Deletes files after 24 hours |
| `docs/contract.md` | The shared contract between the server, the helper and the website |

Built from scratch on December 10, 2026. The commit history shows each piece as it was built.
