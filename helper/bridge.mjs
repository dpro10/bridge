#!/usr/bin/env node
// Bridge helper. Someone's AI asks this computer for something, the person here sees a popup
// and decides, and the answer goes back through Supabase. Runs on Node 22+ and as a Bun binary.

import { createClient } from '@supabase/supabase-js'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { StringDecoder } from 'node:string_decoder'

const VERSION = '0.1.0'
const SITE = process.env.BRIDGE_SITE || 'https://bridgeai-app.vercel.app'
const DOWNLOADS = 'https://tmlntucjubmafblcdats.supabase.co/storage/v1/object/public/downloads'

const HOME = os.homedir()
const CONFIG_DIR = path.join(HOME, '.bridge')
const CONFIG_FILE = path.join(CONFIG_DIR, 'computer.json')
const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'
const DEBUG = !!process.env.BRIDGE_DEBUG

const POPUP_SECONDS = 120
const EXPIRE_MS = 3 * 60_000
const HEARTBEAT_MS = 15_000
const POLL_MS = 5_000
const MAX_OUTPUT = 60_000
const MAX_READ = 50 * 1024 * 1024
const MAX_INLINE = 200_000
const MAX_LIST = 500
const SHOT_MAX = 1568
const NEWER = 'This request needs a newer Bridge. Run the install line again.'
const SCREEN_OFF =
  'Screen recording is off for this terminal app. Turn it on in System Settings > Privacy & Security > Screen & System Audio Recording, then ask again.'
const NO_CLAUDE =
  'Claude Code is not installed on this computer. Install it from https://claude.com/claude-code and sign in, then ask again.'

// ---------- terminal output ----------

const COLOR = !!process.stdout.isTTY && !process.env.NO_COLOR
const tint = (code) => (s) => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : String(s))
const bold = tint('1')
const dim = tint('2')
const red = tint('31')
const green = tint('32')
const yellow = tint('33')
const INDENT = '          '

function say(text = '') {
  process.stdout.write(text + '\n')
}
function clock() {
  const d = new Date()
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
}
function note(text) {
  say(`${dim(clock())}  ${text}`)
}
function debug(text) {
  if (DEBUG) note(dim(`[debug] ${text}`))
}

// An error whose message is written for people (it goes to the AI and the terminal as is).
class Plain extends Error {}
const plain = (message) => new Plain(message)
const errText = (e) => (e instanceof Error ? e.message : String(e)) || 'Something went wrong.'

// ---------- small helpers ----------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const nowIso = () => new Date().toISOString()
const secondsSince = (t) => Math.round((Date.now() - t) / 100) / 10
const quote = (s) => `"${s}"`

function fmtBytes(n) {
  if (!Number.isFinite(n)) return '?'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

// Removes terminal color codes and control characters, so nothing can hide text or move the cursor.
function clean(s) {
  return String(s ?? '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f‪-‮⁦-⁩]/g, '?')
}

function oneLine(s, max) {
  const t = clean(String(s ?? '').replace(/\s+/g, ' ')).trim()
  return t.length > max ? t.slice(0, max - 3) + '...' : t
}

// Shows at most maxLines lines and maxChars characters, and says how much was left out.
function clipBlock(text, maxChars, maxLines) {
  const t = clean(String(text ?? '').replace(/\r\n?/g, '\n')).trim()
  let shown = t.split('\n').slice(0, maxLines).join('\n')
  if (shown.length > maxChars) shown = shown.slice(0, maxChars)
  const hidden = t.length - shown.length
  return hidden > 0 ? `${shown}\n... (${hidden.toLocaleString('en-US')} more characters not shown)` : shown
}

function clampSecs(value, fallback, max) {
  const n = Number(value)
  const v = Number.isFinite(n) && n > 0 ? Math.round(n) : fallback
  return Math.min(Math.max(v, 1), max)
}

function isNewer(a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false
    if (x !== y) return x > y
  }
  return false
}

function run1(cmd, args) {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    return r.status === 0 ? String(r.stdout).trim() : ''
  } catch {
    return ''
  }
}

function isExecutable(file) {
  try {
    if (!fs.statSync(file).isFile()) return false
    if (!IS_WIN) fs.accessSync(file, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

function which(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue
    const file = path.join(dir, name)
    if (isExecutable(file)) return file
  }
  return null
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

function statSafe(p) {
  try {
    return fs.statSync(p)
  } catch {
    return null
  }
}

function lstatSafe(p) {
  try {
    return fs.lstatSync(p)
  } catch {
    return null
  }
}

// ---------- paths ----------

// "~" is the home folder and a relative path starts there.
function expand(p) {
  let s = String(p ?? '').trim()
  if (!s || s === '~') return HOME
  if (s.startsWith('~/') || (IS_WIN && s.startsWith('~\\'))) s = path.join(HOME, s.slice(2))
  return path.resolve(HOME, s)
}

function tilde(p) {
  if (!p) return p
  if (p === HOME) return '~'
  const base = HOME.endsWith(path.sep) ? HOME : HOME + path.sep
  return p.startsWith(base) ? '~' + path.sep + p.slice(base.length) : p
}

// The real location of a path, even when the last parts do not exist yet (so links cannot hide a secret place).
function realish(p) {
  const tail = []
  let cur = p
  for (let i = 0; i < 200; i++) {
    try {
      return path.join(fs.realpathSync.native(cur), ...tail)
    } catch {}
    const up = path.dirname(cur)
    if (up === cur) break
    tail.unshift(path.basename(cur))
    cur = up
  }
  return p
}

// ---------- secret places ----------

const SECRET = [
  /(^|[\s/\\"'`=:~(])\.(ssh|gnupg|aws|bridge|netrc|kube|docker)(?![a-z0-9_-])/,
  /\.config[/\\]gh(?![a-z0-9_.-])/,
  /library[/\\](keychains|cookies|safari)(?![a-z0-9_.-])/,
  /library[/\\]containers[/\\]com\.apple\.safari/,
  /application support[/\\](google[/\\]chrome|chromium|firefox|bravesoftware|microsoft edge|arc|vivaldi|com\.operasoftware)/,
  /\.mozilla[/\\]firefox|\.config[/\\](google-chrome|chromium|bravesoftware|microsoft-edge|vivaldi|opera)/,
  /appdata[/\\](local|roaming)[/\\](google[/\\]chrome|chromium|mozilla[/\\]firefox|microsoft[/\\]edge|bravesoftware|vivaldi|opera software)/,
  /(^|[^a-z0-9_.-])(sudo|doas)(?![a-z0-9_-])/,
  /(^|[;&|(`{\n]|\$\(|\b(?:then|do|else|exec|xargs|env|command|time|nohup)\s)\s*(\/usr\/bin\/)?security(?![a-z0-9_.-])/,
  /\/usr\/bin\/security(?![a-z0-9_.-])/,
]

function touchesSecret(...texts) {
  return texts.some((t) => {
    if (!t) return false
    const s = String(t).toLowerCase()
    return SECRET.some((re) => re.test(s))
  })
}

// ---------- config (~/.bridge/computer.json) ----------

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
  } catch {
    return null
  }
}

function writeConfig(cfg) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 })
  const tmp = `${CONFIG_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 })
  try {
    fs.chmodSync(tmp, 0o600)
  } catch {}
  fs.renameSync(tmp, CONFIG_FILE)
}

// Read from the file every time, so `bridge reset` in another window takes effect at once.
function isAlways() {
  return readConfig()?.always === true
}

function setAlways(on) {
  const cfg = readConfig()
  if (!cfg) return false
  cfg.always = on
  writeConfig(cfg)
  return true
}

// ---------- this computer ----------

function defaultName() {
  const mac = IS_MAC ? run1('scutil', ['--get', 'ComputerName']) : ''
  return mac || os.hostname().replace(/\.local$/i, '') || 'Computer'
}

function userName() {
  try {
    return os.userInfo().username
  } catch {
    return process.env.USER || process.env.USERNAME || ''
  }
}

function defaultPerson() {
  let full = ''
  if (IS_MAC) full = run1('id', ['-F'])
  else if (!IS_WIN) full = (run1('getent', ['passwd', userName()]).split(':')[4] || '').split(',')[0]
  return full.trim() || userName() || 'Someone'
}

function platformLabel() {
  const arch = process.arch
  if (IS_MAC) return `macOS ${run1('sw_vers', ['-productVersion']) || os.release()} ${arch}`
  if (IS_WIN) return `Windows ${os.release()} ${arch}`
  let pretty = ''
  try {
    pretty = (fs.readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]*)"?/m) || [])[1] || ''
  } catch {}
  return `${pretty || 'Linux'} ${arch}`.slice(0, 40)
}

function isCompiled() {
  const script = process.argv[1] || ''
  return /\$bunfs|~BUN/.test(script) || (!!process.versions.bun && !/\.(m?js|cjs|ts)$/i.test(script))
}

// How the person runs this program again, for example "bridge reset" or "~/.bridge/bin/bridge reset".
function selfCommand(sub) {
  let cmd
  if (isCompiled()) {
    const exe = process.execPath
    const found = which(IS_WIN ? 'bridge.exe' : 'bridge')
    let same = false
    try {
      same = !!found && fs.realpathSync(found) === fs.realpathSync(exe)
    } catch {}
    if (same) cmd = 'bridge'
    else if (IS_WIN) cmd = `& "${exe}"`
    else cmd = /\s/.test(exe) ? quote(exe) : tilde(exe)
  } else {
    const script = process.argv[1] || 'bridge.mjs'
    cmd = `node ${/\s/.test(script) ? quote(script) : tilde(script)}`
  }
  return sub ? `${cmd} ${sub}` : cmd
}

// ---------- running programs ----------

// Runs a program and collects its output. Never throws.
function capture(cmd, args, timeoutMs = 30_000, options = {}) {
  const { onSpawn, ...spawnOptions } = options
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false
    const finish = (code, extra = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr: stderr + extra, timedOut })
    }
    let child
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...spawnOptions })
    } catch (e) {
      resolve({ code: -1, stdout, stderr: errText(e), timedOut })
      return
    }
    onSpawn?.(child)
    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGKILL')
      } catch {}
    }, timeoutMs)
    child.stdout.on('data', (b) => (stdout += b))
    child.stderr.on('data', (b) => (stderr += b))
    child.on('error', (e) => finish(-1, errText(e)))
    child.on('close', (code) => finish(code ?? -1))
  })
}

// Stops a program and everything it started.
function killTree(child, signal) {
  if (!child?.pid) return
  if (IS_WIN) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => {})
    } catch {}
    return
  }
  try {
    process.kill(-child.pid, signal)
  } catch {
    try {
      child.kill(signal)
    } catch {}
  }
}

// Waits for a program to end. If something it left in the background keeps the output open, moves on anyway.
function waitExit(child) {
  return new Promise((resolve, reject) => {
    let exit = null
    let settled = false
    const finish = () => {
      if (settled || !exit) return
      settled = true
      resolve(exit)
    }
    child.once('error', (e) => {
      if (settled) return
      settled = true
      reject(e)
    })
    child.once('exit', (code, signal) => {
      exit = { code, signal }
      setTimeout(() => {
        child.stdout?.destroy()
        child.stderr?.destroy()
        finish()
      }, 1500)
    })
    child.once('close', (code, signal) => {
      exit ||= { code, signal }
      finish()
    })
  })
}

const PS_START =
  "$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8\n"
const psEncode = (script) => Buffer.from(script, 'utf16le').toString('base64')
const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass']

function userShell() {
  const s = process.env.SHELL
  if (s && path.isAbsolute(s) && isExecutable(s)) return s
  return '/bin/sh'
}

function shellFor(command) {
  if (IS_WIN) return ['powershell.exe', [...PS_ARGS, '-EncodedCommand', psEncode(PS_START + command)]]
  const sh = userShell()
  const base = path.basename(sh)
  return [sh, base === 'csh' || base === 'tcsh' ? ['-c', command] : ['-l', '-c', command]]
}

// The last n lines of some output, without colors, keeping only the latest state of progress bars.
function tailLines(text, n) {
  const lines = text
    .slice(-16_000)
    .split('\n')
    .map((line) => {
      const parts = line.split('\r')
      let last = parts.pop()
      while (!last && parts.length) last = parts.pop()
      const t = clean(last || '').replace(/\s+$/, '')
      return t.length > 300 ? t.slice(0, 297) + '...' : t
    })
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines.slice(-n)
}

// ---------- images ----------

function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++
        continue
      }
      const m = buf[i + 1]
      if (m === 0xff) {
        i++
        continue
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2
        continue
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) }
      }
      i += 2 + buf.readUInt16BE(i + 2)
    }
  }
  return { width: null, height: null }
}

function sipsSize(file) {
  const out = run1('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file])
  const w = Number((out.match(/pixelWidth:\s*(\d+)/) || [])[1])
  const h = Number((out.match(/pixelHeight:\s*(\d+)/) || [])[1])
  return w && h ? { width: w, height: h } : null
}

function hasData(file) {
  const st = statSafe(file)
  return !!st && st.isFile() && st.size > 0
}

// ---------- files ----------

const MIME = {
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json',
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', cjs: 'text/javascript',
  jsx: 'text/javascript', ts: 'text/plain', tsx: 'text/plain', xml: 'application/xml', yaml: 'application/yaml',
  yml: 'application/yaml', toml: 'text/plain', ini: 'text/plain', log: 'text/plain', sql: 'application/sql',
  py: 'text/x-python', sh: 'text/x-shellscript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp',
  tif: 'image/tiff', tiff: 'image/tiff', ico: 'image/x-icon', pdf: 'application/pdf', zip: 'application/zip',
  gz: 'application/gzip', tar: 'application/x-tar', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

function mimeOf(name, text) {
  const ext = path.extname(name).slice(1).toLowerCase()
  return MIME[ext] || (text ? 'text/plain' : 'application/octet-stream')
}

function isText(buf) {
  if (buf.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return true
  } catch {
    return false
  }
}

function safeName(name) {
  const s = String(name)
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+/, '')
    .slice(-120)
  return s || 'file'
}

function fsError(e, full, noun) {
  const where = tilde(full)
  switch (e?.code) {
    case 'ENOENT':
      return plain(`There is no ${noun} at ${where}.`)
    case 'EACCES':
    case 'EPERM':
      return plain(
        `This computer did not let Bridge open ${where}.` +
          (IS_MAC ? ' The terminal app may need access in System Settings > Privacy & Security > Files and Folders.' : ''),
      )
    case 'ENOTDIR':
      return plain(`Part of ${where} is a file, not a folder.`)
    case 'EISDIR':
      return plain(`${where} is a folder.`)
    case 'ENOSPC':
      return plain('This computer is out of disk space.')
    default:
      return plain(errText(e))
  }
}

// ---------- request kinds ----------
// prepare(input) checks the request and describes it; work(ctx) does it after the person says yes.

function kindRun(input) {
  const command = typeof input.command === 'string' ? input.command : ''
  if (!command.trim()) throw plain('The request did not include a command.')
  const cwd = expand(input.cwd || '~')
  const timeout = clampSecs(input.timeout, 120, 900)
  return {
    label: `run ${quote(oneLine(command, 60))}`,
    ask: `to run ${quote(oneLine(command, 100))}`,
    popup: `wants to run this command:\n\n${clipBlock(command, 700, 14)}\n\nIn folder: ${tilde(cwd)}`,
    secret: touchesSecret(command, input.cwd, cwd, realish(cwd)),
    work: (ctx) => runCommand(command, cwd, timeout, ctx),
    summary: (r) =>
      (r.signal ? `Stopped after ${timeout} seconds` : `Exit code ${r.exit_code}`) +
      `, ${fmtBytes(Buffer.byteLength(r.output || ''))} of output.`,
  }
}

async function runCommand(command, cwd, timeout, ctx) {
  if (!isDir(cwd)) throw plain(`That folder does not exist on this computer: ${tilde(cwd)}`)
  const [file, args] = shellFor(command)
  const started = Date.now()
  let out = ''
  let truncated = false
  let child
  try {
    child = spawn(file, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: !IS_WIN, windowsHide: true })
  } catch (e) {
    throw plain(`Could not start the command: ${errText(e)}`)
  }
  ctx.track(child)
  const decoders = [new StringDecoder('utf8'), new StringDecoder('utf8')]
  const add = (s) => {
    if (!s) return
    out += s
    if (out.length > MAX_OUTPUT * 2) {
      out = out.slice(-MAX_OUTPUT)
      truncated = true
    }
    ctx.progress(() => tailLines(out, 20))
  }
  child.stdout.on('data', (b) => add(decoders[0].write(b)))
  child.stderr.on('data', (b) => add(decoders[1].write(b)))
  let stopped = false
  let hard = null
  const timer = setTimeout(() => {
    stopped = true
    killTree(child, 'SIGTERM')
    hard = setTimeout(() => killTree(child, 'SIGKILL'), 3000)
  }, timeout * 1000)
  let exit
  try {
    exit = await waitExit(child)
  } catch (e) {
    throw plain(`Could not start the command: ${errText(e)}`)
  } finally {
    clearTimeout(timer)
    clearTimeout(hard)
  }
  add(decoders[0].end())
  add(decoders[1].end())
  if (out.length > MAX_OUTPUT) {
    out = out.slice(-MAX_OUTPUT)
    truncated = true
  }
  let output = out
  if (stopped) output += `${output && !output.endsWith('\n') ? '\n' : ''}[Bridge stopped this command after ${timeout} seconds.]`
  const result = { exit_code: exit.code, output, truncated, seconds: secondsSince(started), cwd }
  if (exit.signal) result.signal = exit.signal
  return result
}

function kindRead(input) {
  const p = typeof input.path === 'string' ? input.path : ''
  if (!p.trim()) throw plain('The request did not say which file.')
  const full = expand(p)
  const st = statSafe(full)
  return {
    label: `send a copy of ${tilde(full)}`,
    ask: `for a copy of ${tilde(full)}`,
    popup: `wants a copy of this file:\n\n${tilde(full)}${st?.isFile() ? ` (${fmtBytes(st.size)})` : ''}`,
    secret: touchesSecret(p, full, realish(full)),
    work: (ctx) => readWork(full, ctx),
    summary: (r) => `Sent ${fmtBytes(r.size)}${r.storage_path ? ' as an upload' : ''}.`,
  }
}

async function readWork(full, ctx) {
  let st
  try {
    st = await fsp.stat(full)
  } catch (e) {
    throw fsError(e, full, 'file')
  }
  if (st.isDirectory()) throw plain(`${tilde(full)} is a folder, not a file. Ask for a list of it instead.`)
  if (!st.isFile()) throw plain(`${tilde(full)} is not a normal file.`)
  if (st.size > MAX_READ) throw plain(`That file is ${fmtBytes(st.size)}. Bridge can send files up to 50 MB.`)
  let buf
  try {
    buf = await fsp.readFile(full)
  } catch (e) {
    throw fsError(e, full, 'file')
  }
  const name = path.basename(full)
  const text = isText(buf)
  const mime = mimeOf(name, text)
  const result = { path: full, name, size: buf.length, mime }
  if (text && buf.length <= MAX_INLINE) result.text = buf.toString('utf8')
  else result.storage_path = await ctx.upload(safeName(name), buf, mime)
  return result
}

function kindList(input) {
  const raw = typeof input.path === 'string' && input.path.trim() ? input.path : '~'
  const full = expand(raw)
  return {
    label: `see the folder ${tilde(full)}`,
    ask: `to see the folder ${tilde(full)}`,
    popup: `wants to see what is in this folder:\n\n${tilde(full)}`,
    secret: touchesSecret(raw, full, realish(full)),
    work: () => listWork(full),
    summary: (r) => `Sent ${r.total} ${r.total === 1 ? 'entry' : 'entries'}${r.truncated ? `, the first ${r.entries.length} of them` : ''}.`,
  }
}

async function listWork(full) {
  let st
  try {
    st = await fsp.stat(full)
  } catch (e) {
    throw fsError(e, full, 'folder')
  }
  if (!st.isDirectory()) throw plain(`${tilde(full)} is a file, not a folder. Ask for a copy of it instead.`)
  let items
  try {
    items = await fsp.readdir(full, { withFileTypes: true })
  } catch (e) {
    throw fsError(e, full, 'folder')
  }
  const typed = items.map((d) => ({
    name: d.name,
    type: d.isDirectory() ? 'folder' : d.isFile() ? 'file' : d.isSymbolicLink() ? 'link' : 'other',
  }))
  typed.sort(
    (a, b) =>
      (a.type === 'folder' ? 0 : 1) - (b.type === 'folder' ? 0 : 1) ||
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }),
  )
  const entries = await Promise.all(
    typed.slice(0, MAX_LIST).map(async (e) => {
      try {
        const s = await fsp.lstat(path.join(full, e.name))
        return { name: e.name, type: e.type, size: e.type === 'folder' ? null : s.size, modified: s.mtime.toISOString() }
      } catch {
        return { name: e.name, type: e.type, size: null, modified: null }
      }
    }),
  )
  return { path: full, entries, total: typed.length, truncated: typed.length > MAX_LIST }
}

function kindWrite(input) {
  const p = typeof input.path === 'string' ? input.path : ''
  if (!p.trim()) throw plain('The request did not say where to save the file.')
  if (typeof input.content !== 'string') throw plain('Bridge can only save text, and the request did not include any.')
  const full = expand(p)
  const overwrite = input.overwrite === true
  const bytes = Buffer.byteLength(input.content, 'utf8')
  const existing = lstatSafe(full)
  let extra = ''
  if (existing?.isDirectory()) extra = '\nThere is a folder with this name, so this will not work.'
  else if (existing && overwrite) extra = '\nThis replaces a file that is already there.'
  else if (existing) extra = '\nA file with this name is already there. Bridge will keep it and not save this one.'
  return {
    label: `save ${tilde(full)}`,
    ask: `to save ${tilde(full)} (${fmtBytes(bytes)})`,
    popup: `wants to save a file:\n\n${tilde(full)} (${fmtBytes(bytes)})${extra}`,
    secret: touchesSecret(p, full, realish(full)),
    work: () => writeWork(full, input.content, overwrite),
    summary: (r) => `${r.created ? 'Saved' : 'Replaced the old file with'} ${fmtBytes(r.bytes)}.`,
  }
}

async function writeWork(full, content, overwrite) {
  const st = lstatSafe(full)
  if (st?.isDirectory()) throw plain(`${tilde(full)} is a folder. Give a file name instead.`)
  if (st && !overwrite) throw plain('That file already exists. Ask again with overwrite to replace it.')
  try {
    await fsp.mkdir(path.dirname(full), { recursive: true })
    await fsp.writeFile(full, content, { encoding: 'utf8', flag: overwrite ? 'w' : 'wx' })
  } catch (e) {
    if (e?.code === 'EEXIST') throw plain('That file already exists. Ask again with overwrite to replace it.')
    throw fsError(e, full, 'file')
  }
  return { path: full, bytes: Buffer.byteLength(content, 'utf8'), created: !st }
}

function kindScreen() {
  return {
    label: 'see your screen',
    ask: 'to see your screen (one screenshot)',
    popup: 'wants to see your screen (one screenshot).',
    secret: false,
    work: (ctx) => screenWork(ctx),
    summary: (r) => `Sent a ${r.width ?? '?'} x ${r.height ?? '?'} screenshot (${fmtBytes(r.size)}).`,
  }
}

async function screenWork(ctx) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-'))
  try {
    const file = path.join(dir, IS_MAC || IS_WIN ? 'screen.jpg' : 'screen.png')
    const mime = IS_MAC || IS_WIN ? 'image/jpeg' : 'image/png'
    if (IS_MAC) await macShot(file)
    else if (IS_WIN) await winShot(file)
    else await linuxShot(file)
    const buf = await fsp.readFile(file)
    const size = (IS_MAC && sipsSize(file)) || imageSize(buf)
    const key = await ctx.upload(path.basename(file), buf, mime)
    return { storage_path: key, mime, width: size.width, height: size.height, size: buf.length }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function macShot(file) {
  const r = await capture('screencapture', ['-x', '-t', 'jpg', file], 30_000)
  if (r.code !== 0 || !hasData(file)) {
    const raw = r.stderr.trim()
    throw plain(raw ? `${SCREEN_OFF} ${raw}` : SCREEN_OFF)
  }
  const size = sipsSize(file)
  if (size && Math.max(size.width, size.height) > SHOT_MAX) await capture('sips', ['-Z', String(SHOT_MAX), file], 30_000)
}

const WIN_SHOT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
try {
  Add-Type -Namespace BridgeShot -Name Dpi -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
  [void][BridgeShot.Dpi]::SetProcessDPIAware()
} catch {}
$max = [int]$env:BRIDGE_SHOT_MAX
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$g.Dispose()
$long = [Math]::Max($bmp.Width, $bmp.Height)
if ($long -gt $max) {
  $scale = $max / $long
  $w = [int][Math]::Round($bmp.Width * $scale)
  $h = [int][Math]::Round($bmp.Height * $scale)
  $small = New-Object System.Drawing.Bitmap $w, $h
  $g2 = [System.Drawing.Graphics]::FromImage($small)
  $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g2.DrawImage($bmp, 0, 0, $w, $h)
  $g2.Dispose()
  $bmp.Dispose()
  $bmp = $small
}
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, [long]80)
$bmp.Save($env:BRIDGE_SHOT, $codec, $params)
$bmp.Dispose()
`

async function winShot(file) {
  const r = await capture('powershell.exe', [...PS_ARGS, '-EncodedCommand', psEncode(WIN_SHOT)], 60_000, {
    env: { ...process.env, BRIDGE_SHOT: file, BRIDGE_SHOT_MAX: String(SHOT_MAX) },
  })
  if (r.code !== 0 || !hasData(file)) throw plain(`Bridge could not take a screenshot. ${oneLine(r.stderr, 400)}`.trim())
}

async function linuxShot(file) {
  const tries = [
    ['grim', [file]],
    ['gnome-screenshot', ['-f', file]],
    ['spectacle', ['-b', '-n', '-o', file]],
    ['scrot', [file]],
    ['import', ['-window', 'root', file]],
  ]
  for (const [cmd, args] of tries) {
    if (!which(cmd)) continue
    const r = await capture(cmd, args, 30_000)
    if (r.code === 0 && hasData(file)) {
      const size = imageSize(fs.readFileSync(file))
      const tool = which('magick') || which('convert')
      if (tool && Math.max(size.width || 0, size.height || 0) > SHOT_MAX) {
        await capture(tool, [file, '-resize', `${SHOT_MAX}x${SHOT_MAX}>`, file], 30_000)
      }
      return
    }
  }
  throw plain('Bridge could not take a screenshot here. Install grim, gnome-screenshot, scrot, or ImageMagick, then ask again.')
}

function findClaude() {
  const names = IS_WIN ? ['claude.exe', 'claude.cmd'] : ['claude']
  for (const name of names) {
    const found = which(name)
    if (found) return found
  }
  const extra = IS_WIN
    ? [
        path.join(HOME, '.local', 'bin', 'claude.exe'),
        path.join(HOME, '.claude', 'local', 'claude.exe'),
        path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'npm', 'claude.cmd'),
      ]
    : [path.join(HOME, '.claude', 'local', 'claude'), path.join(HOME, '.local', 'bin', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']
  return extra.find(isExecutable) || null
}

function kindClaude(input) {
  const task = typeof input.task === 'string' ? input.task : ''
  if (!task.trim()) throw plain('The request did not include a job for Claude.')
  const bin = findClaude()
  if (!bin) throw plain(NO_CLAUDE)
  const cwd = expand(input.cwd || '~')
  const timeout = clampSecs(input.timeout, 900, 3600)
  return {
    label: `Claude Code job ${quote(oneLine(task, 50))}`,
    ask: `Claude Code to do a job: ${quote(oneLine(task, 90))}`,
    popup:
      `wants Claude Code on this computer to do this job:\n\n${clipBlock(task, 800, 16)}\n\nIn folder: ${tilde(cwd)}\n` +
      'Claude will be able to read and change files and run commands there until the job ends.',
    secret: touchesSecret(task, input.cwd, cwd, realish(cwd)),
    work: (ctx) => claudeWork(bin, task, cwd, timeout, ctx),
    summary: (r) => `Claude Code finished in ${Math.round(r.seconds)} seconds${r.turns ? `, ${r.turns} turns` : ''}.`,
  }
}

// Variables a parent Claude Code session sets. A job here is its own session, so they are left out.
const PARENT_SESSION = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_CODE_(ENTRYPOINT|SESSION_\w+|SESSION|CHILD_\w+|MESSAGING_\w+|EXECPATH|SSE_PORT|STARTER_\w+))$/

function claudeEnv() {
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (PARENT_SESSION.test(key)) delete env[key]
  return env
}

function shortPath(p, cwd) {
  if (typeof p !== 'string' || !p) return '?'
  const base = cwd.endsWith(path.sep) ? cwd : cwd + path.sep
  return p.startsWith(base) ? p.slice(base.length) : tilde(p)
}

function describeTool(name, input, cwd) {
  const i = input && typeof input === 'object' ? input : {}
  switch (name) {
    case 'Bash':
      return `Running: ${oneLine(i.command, 160)}`
    case 'Read':
      return `Reading ${shortPath(i.file_path, cwd)}`
    case 'Edit':
    case 'MultiEdit':
      return `Editing ${shortPath(i.file_path, cwd)}`
    case 'NotebookEdit':
      return `Editing ${shortPath(i.notebook_path, cwd)}`
    case 'Write':
      return `Writing ${shortPath(i.file_path, cwd)}`
    default:
      return oneLine(name || 'Tool', 80)
  }
}

// Reads Claude Code's stream-json lines and turns them into short progress lines and a final answer.
function claudeParser(cwd, onStep) {
  const state = { final: null, sessionId: null, noise: [] }
  state.line = (raw) => {
    const line = raw.trim()
    if (!line) return
    let ev
    try {
      ev = JSON.parse(line)
    } catch {
      state.noise.push(oneLine(line, 300))
      state.noise = state.noise.slice(-5)
      return
    }
    if (ev?.type === 'system' && ev.session_id) state.sessionId = ev.session_id
    if (ev?.type === 'assistant' && Array.isArray(ev.message?.content)) {
      for (const block of ev.message.content) {
        if (block?.type === 'tool_use') onStep(describeTool(block.name, block.input, cwd))
        else if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) onStep(oneLine(block.text, 120))
      }
    }
    if (ev?.type === 'result') state.final = ev
  }
  return state
}

async function claudeWork(bin, task, cwd, timeout, ctx) {
  if (!isDir(cwd)) throw plain(`That folder does not exist on this computer: ${tilde(cwd)}`)
  // The job goes in on stdin, so it can never be mistaken for an option or a command name.
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'bypassPermissions']
  const env = claudeEnv()
  const started = Date.now()
  const steps = []
  const parser = claudeParser(cwd, (step) => {
    steps.push(step)
    if (steps.length > 40) steps.splice(0, steps.length - 40)
    ctx.progress(() => steps.slice(-40))
  })
  let child
  try {
    child = /\.(cmd|bat)$/i.test(bin)
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${bin}" ${args.join(' ')}"`], {
          cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: true,
        })
      : spawn(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: !IS_WIN, windowsHide: true })
  } catch (e) {
    throw plain(`Could not start Claude Code: ${errText(e)}`)
  }
  ctx.track(child)
  child.stdin.on('error', () => {})
  child.stdin.end(task)
  const dec = new StringDecoder('utf8')
  let pending = ''
  child.stdout.on('data', (b) => {
    pending += dec.write(b)
    let at
    while ((at = pending.indexOf('\n')) >= 0) {
      parser.line(pending.slice(0, at))
      pending = pending.slice(at + 1)
    }
  })
  let errTail = ''
  child.stderr.on('data', (b) => (errTail = (errTail + b).slice(-2000)))
  let stopped = false
  let hard = null
  const timer = setTimeout(() => {
    stopped = true
    killTree(child, 'SIGTERM')
    hard = setTimeout(() => killTree(child, 'SIGKILL'), 3000)
  }, timeout * 1000)
  try {
    await waitExit(child)
  } catch (e) {
    throw plain(`Could not start Claude Code: ${errText(e)}`)
  } finally {
    clearTimeout(timer)
    clearTimeout(hard)
  }
  parser.line(pending + dec.end())
  const seconds = secondsSince(started)
  const f = parser.final
  if (f && !f.is_error && (!f.subtype || f.subtype === 'success')) {
    return {
      output: typeof f.result === 'string' ? f.result : '',
      seconds,
      turns: f.num_turns,
      cost_usd: f.total_cost_usd,
      session_id: f.session_id || parser.sessionId || undefined,
    }
  }
  if (stopped) throw plain(`Claude Code ran out of time after ${timeout} seconds and was stopped.`)
  if (f) throw plain(`Claude Code stopped with a problem: ${oneLine(f.result || f.subtype || 'unknown', 600)}`)
  const why = oneLine([...parser.noise, errTail].join(' '), 600)
  throw plain(`Claude Code stopped without an answer${why ? `: ${why}` : '.'}`)
}

const KINDS = { run: kindRun, read: kindRead, list: kindList, write: kindWrite, screen: kindScreen, claude: kindClaude }

// ---------- asking the person ----------

let popupChild = null

async function macPopup(text, secret, seconds) {
  const buttons = secret ? '{"Deny", "Allow once"}' : '{"Deny", "Allow once", "Always allow"}'
  const script = [
    'on run argv',
    'activate',
    `set r to display dialog (item 1 of argv) with title "Bridge" buttons ${buttons} default button "Deny" cancel button "Deny" giving up after ${seconds} with icon ${secret ? 'caution' : 'note'}`,
    'if gave up of r then return "timeout"',
    'return button returned of r',
    'end run',
  ]
  const message = text.startsWith('-') ? ` ${text}` : text
  const r = await capture('osascript', [...script.flatMap((l) => ['-e', l]), message], (seconds + 15) * 1000, {
    onSpawn: (c) => (popupChild = c),
  })
  popupChild = null
  const out = r.stdout.trim()
  if (r.code === 0) {
    if (out === 'Allow once') return 'once'
    if (out === 'Always allow' && !secret) return 'always'
    if (out === 'timeout') return 'timeout'
    return 'deny'
  }
  if (/-128\b/.test(r.stderr)) return 'deny'
  if (r.timedOut) return 'timeout'
  debug(`popup failed: ${oneLine(r.stderr, 200)}`)
  return null
}

const WIN_POPUP = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
try {
  Add-Type -Namespace BridgeUi -Name Dpi -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
  [void][BridgeUi.Dpi]::SetProcessDPIAware()
} catch {}
[System.Windows.Forms.Application]::EnableVisualStyles()
$secret = $env:BRIDGE_POPUP_SECRET -eq '1'
$seconds = [int]$env:BRIDGE_POPUP_SECONDS
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Bridge'
$form.TopMost = $true
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.AutoSize = $true
$form.AutoSizeMode = 'GrowAndShrink'
$form.Padding = New-Object System.Windows.Forms.Padding 18
$form.Font = New-Object System.Drawing.Font 'Segoe UI', 10
$layout = New-Object System.Windows.Forms.TableLayoutPanel
$layout.AutoSize = $true
$layout.ColumnCount = 1
$layout.RowCount = 2
$label = New-Object System.Windows.Forms.Label
$label.AutoSize = $true
$label.UseMnemonic = $false
$label.MaximumSize = New-Object System.Drawing.Size 560, 0
$label.Margin = New-Object System.Windows.Forms.Padding 0, 0, 0, 16
$label.Text = ($env:BRIDGE_POPUP_TEXT -replace "\`r?\`n", "\`r\`n")
$row = New-Object System.Windows.Forms.FlowLayoutPanel
$row.AutoSize = $true
$row.WrapContents = $false
$row.Anchor = 'Right'
function New-Choice([string]$text, $result) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $text
  $b.AutoSize = $true
  $b.UseMnemonic = $false
  $b.MinimumSize = New-Object System.Drawing.Size 110, 34
  $b.DialogResult = $result
  $row.Controls.Add($b)
  return $b
}
$deny = New-Choice 'Deny' ([System.Windows.Forms.DialogResult]::No)
[void](New-Choice 'Allow once' ([System.Windows.Forms.DialogResult]::Yes))
if (-not $secret) { [void](New-Choice 'Always allow' ([System.Windows.Forms.DialogResult]::OK)) }
$layout.Controls.Add($label, 0, 0)
$layout.Controls.Add($row, 0, 1)
$form.Controls.Add($layout)
$form.AcceptButton = $deny
$form.CancelButton = $deny
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = [Math]::Max(1, $seconds) * 1000
$timer.Add_Tick({ $timer.Stop(); $form.DialogResult = [System.Windows.Forms.DialogResult]::Abort })
$form.Add_Shown({ $form.Activate(); [void]$deny.Focus(); $timer.Start() })
$result = $form.ShowDialog()
$timer.Dispose()
switch ($result) {
  'Yes' { 'once' }
  'OK' { 'always' }
  'Abort' { 'timeout' }
  default { 'deny' }
}
`

async function winPopup(text, secret, seconds) {
  const r = await capture('powershell.exe', [...PS_ARGS, '-STA', '-EncodedCommand', psEncode(WIN_POPUP)], (seconds + 20) * 1000, {
    env: { ...process.env, BRIDGE_POPUP_TEXT: text, BRIDGE_POPUP_SECRET: secret ? '1' : '0', BRIDGE_POPUP_SECONDS: String(seconds) },
    onSpawn: (c) => (popupChild = c),
  })
  popupChild = null
  const out = r.stdout.trim().split(/\r?\n/).pop()
  if (r.code === 0 && ['once', 'always', 'deny', 'timeout'].includes(out)) return out === 'always' && secret ? 'deny' : out
  if (r.timedOut) return 'timeout'
  debug(`popup failed: ${oneLine(r.stderr, 200)}`)
  return null
}

async function linuxPopup(text, secret, seconds) {
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return null
  const track = { onSpawn: (c) => (popupChild = c) }
  if (which('zenity')) {
    const args = ['--question', '--title=Bridge', `--text=${text}`, '--no-markup', '--default-cancel',
      '--ok-label=Allow once', '--cancel-label=Deny', `--timeout=${seconds}`, '--width=480']
    if (!secret) args.push('--extra-button=Always allow')
    const r = await capture('zenity', args, (seconds + 15) * 1000, track)
    popupChild = null
    if (r.code === 0) return 'once'
    if (r.code === 1) return !secret && r.stdout.trim() === 'Always allow' ? 'always' : 'deny'
    if (r.code === 5 || r.timedOut) return 'timeout'
  }
  if (which('kdialog')) {
    const items = secret ? ['Deny', 'Allow once'] : ['Deny', 'Allow once', 'Always allow']
    const r = await capture('kdialog', ['--title', 'Bridge', '--combobox', text, ...items, '--default', 'Deny'], seconds * 1000, track)
    popupChild = null
    if (r.timedOut) return 'timeout'
    if (r.code === 0) {
      const v = r.stdout.trim()
      return v === 'Allow once' ? 'once' : v === 'Always allow' && !secret ? 'always' : 'deny'
    }
    if (r.code === 1) return 'deny'
  }
  return null
}

function guiPopup(text, secret, seconds) {
  if (IS_MAC) return macPopup(text, secret, seconds)
  if (IS_WIN) return winPopup(text, secret, seconds)
  return linuxPopup(text, secret, seconds)
}

let lineReader = null
let waitingForLine = null
let stdinEnded = false

// Resolves with the next line typed, null when input has ended, or undefined after ms.
function readAnswer(ms) {
  if (!lineReader) {
    lineReader = readline.createInterface({ input: process.stdin, terminal: false })
    lineReader.on('line', (l) => {
      const w = waitingForLine
      waitingForLine = null
      w?.(l)
    })
    lineReader.on('close', () => {
      stdinEnded = true
      const w = waitingForLine
      waitingForLine = null
      w?.(null)
    })
  }
  if (stdinEnded) return Promise.resolve(null)
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      waitingForLine = null
      resolve(undefined)
    }, ms)
    waitingForLine = (l) => {
      clearTimeout(t)
      resolve(l)
    }
  })
}

async function terminalAsk(text, secret, seconds) {
  say('')
  for (const line of clean(text).split('\n')) say(`    ${line}`)
  process.stdout.write(bold(secret ? 'Allow? [y] once  [N] no: ' : 'Allow? [y] once  [a] always  [N] no: '))
  const line = await readAnswer(seconds * 1000)
  if (line === undefined || line === null) {
    say('')
    return line === undefined ? 'timeout' : 'deny'
  }
  const a = line.trim().toLowerCase()
  if (a === 'y' || a === 'yes' || a === 'once') return 'once'
  if (!secret && (a === 'a' || a === 'always')) return 'always'
  return 'deny'
}

// ---------- the running helper ----------

let supabase = null
let cfg = null
let owner = 'Someone'
let approveMode = 'popup'
let clockOffset = 0
let shuttingDown = false
let offline = false
let warnedNoGui = false
let beatTimer = null
let pollTimer = null
const seen = new Set()
const active = new Map()

const serverNow = () => Date.now() + clockOffset
const APPROVED = { once: 'Allowed once', always: 'Always allowed', auto: 'Allowed automatically' }

let turn = Promise.resolve()
// Popups are shown one at a time.
function inTurn(fn) {
  const next = turn.then(fn, fn)
  turn = next.catch(() => {})
  return next
}

async function askPerson(text, secret) {
  if (approveMode !== 'terminal') {
    const answer = await guiPopup(text, secret, POPUP_SECONDS)
    if (answer) return answer
    if (!warnedNoGui) {
      warnedNoGui = true
      note(yellow('Could not show a popup, so Bridge will ask here in this window.'))
    }
  }
  return terminalAsk(text, secret, POPUP_SECONDS)
}

function popupText(prep, reason) {
  let t = `${owner}'s AI ${prep.popup}`
  if (reason) t += `\n\nWhy: ${clipBlock(reason, 400, 6)}`
  t += prep.secret
    ? '\n\nThis touches something private (like keys, passwords, or browser data) or needs administrator rights, so Bridge always asks.'
    : `\n\nAlways allow means ${owner}'s AI can do anything on this computer without asking, until you run: ${selfCommand('reset')}`
  return t
}

// Returns 'once', 'always', 'auto', 'deny', or 'timeout'.
async function decide(prep, reason) {
  if (!prep.secret && isAlways()) return 'auto'
  return inTurn(async () => {
    if (shuttingDown) return 'deny'
    if (!prep.secret && isAlways()) return 'auto'
    const answer = await askPerson(popupText(prep, reason), prep.secret)
    if (answer === 'always') {
      try {
        setAlways(true)
        note(yellow(`Always allow is on. ${owner}'s AI will not need to ask. To turn it off, run: ${selfCommand('reset')}`))
      } catch (e) {
        note(red(`Could not save Always allow: ${errText(e)}`))
      }
    }
    return answer
  })
}

// Moves a waiting request on. Returns false if it was no longer waiting (answered somewhere else).
async function claim(id, patch, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const { data, error } = await supabase.from('requests').update(patch).eq('id', id).eq('status', 'waiting').select('id')
    if (!error) return data.length > 0
    debug(`claim failed: ${error.message}`)
    if (i < tries - 1) await sleep(500 * 2 ** i)
  }
  return false
}

async function save(id, patch, tries = 4) {
  let last = null
  for (let i = 0; i < tries; i++) {
    const { error } = await supabase.from('requests').update(patch).eq('id', id)
    if (!error) return true
    last = error
    debug(`save failed: ${error.message}`)
    if (i < tries - 1) await sleep(500 * 2 ** i)
  }
  if (patch.status === 'done') {
    const fallback = { status: 'failed', error: `Bridge could not send the answer back: ${last?.message || 'unknown error'}`, finished_at: nowIso() }
    const { error } = await supabase.from('requests').update(fallback).eq('id', id)
    if (!error) return false
  }
  note(red('Could not send the answer back to Bridge.'))
  return false
}

async function uploadTransfer(id, name, buf, mime) {
  const key = `${id}/${name}`
  let last = null
  for (let i = 0; i < 3; i++) {
    const { error } = await supabase.storage.from('transfers').upload(key, buf, { contentType: mime, upsert: false, cacheControl: '60' })
    if (!error) return key
    if (/already exists/i.test(error.message)) return key
    last = error
    await sleep(1000 * (i + 1))
  }
  throw plain(`The upload did not work: ${last?.message || 'unknown error'}`)
}

// Writes the newest progress lines at most once a second.
function progressWriter(id) {
  let source = null
  let timer = null
  let last = 0
  let sent = ''
  let stopped = false
  let inflight = Promise.resolve()
  const flush = () => {
    timer = null
    if (stopped || !source) return
    const lines = source()
    const json = JSON.stringify(lines)
    if (json === sent) return
    sent = json
    last = Date.now()
    inflight = inflight.then(async () => {
      const { error } = await supabase.from('requests').update({ progress: lines }).eq('id', id)
      if (error) debug(`progress failed: ${error.message}`)
    })
  }
  return {
    set(fn) {
      source = fn
      if (stopped || timer) return
      timer = setTimeout(flush, Math.max(0, 1000 - (Date.now() - last)))
    },
    async stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
      await inflight
      return source ? source() : null
    },
  }
}

async function handleRequest(row) {
  const prepareKind = KINDS[row.kind]
  if (serverNow() - Date.parse(row.created_at) > EXPIRE_MS) {
    if (await claim(row.id, { status: 'expired' })) note(yellow(`Skipped a request from more than 3 minutes ago (${oneLine(row.kind, 20)}).`))
    return
  }
  if (!prepareKind) {
    if (await claim(row.id, { status: 'failed', error: NEWER, finished_at: nowIso() })) {
      note(red(`${owner}'s AI asked for something this Bridge does not know (${oneLine(row.kind, 20)}). ${NEWER}`))
    }
    return
  }
  const reason = oneLine(row.reason || '', 400)
  let prep
  try {
    prep = prepareKind(row.input && typeof row.input === 'object' ? row.input : {})
  } catch (e) {
    const message = errText(e)
    if (await claim(row.id, { status: 'failed', error: message, finished_at: nowIso() })) {
      note(`${owner}'s AI asked for something (${oneLine(row.kind, 20)}). ${red(`Failed: ${message}`)}`)
    }
    return
  }
  note(`${bold(`${owner}'s AI`)} asks ${prep.ask}`)
  if (reason) say(`${INDENT}${dim(`Why: ${reason}`)}`)
  const entry = { state: 'asking', child: null }
  active.set(row.id, entry)
  try {
    const answer = await decide(prep, reason)
    if (shuttingDown) return
    if (answer !== 'once' && answer !== 'always' && answer !== 'auto') {
      if (await claim(row.id, { status: 'denied', approval: 'denied', decided_at: nowIso() })) {
        note(answer === 'timeout' ? yellow(`No answer in 2 minutes, so it was denied: ${prep.label}`) : `${red('Denied:')} ${prep.label}`)
      }
      return
    }
    if (!(await claim(row.id, { status: 'running', approval: answer, decided_at: nowIso() }))) {
      note(dim(`Already answered somewhere else: ${prep.label}`))
      return
    }
    note(`${green(`${APPROVED[answer]}:`)} ${prep.label}`)
    entry.state = 'running'
    const progress = progressWriter(row.id)
    const ctx = {
      id: row.id,
      progress: progress.set,
      upload: (name, buf, mime) => uploadTransfer(row.id, name, buf, mime),
      track: (child) => (entry.child = child),
    }
    let patch
    try {
      const result = await prep.work(ctx)
      patch = { status: 'done', result, finished_at: nowIso() }
    } catch (e) {
      if (!(e instanceof Plain)) debug(e?.stack || String(e))
      patch = { status: 'failed', error: errText(e), finished_at: nowIso() }
    }
    const lines = await progress.stop()
    if (lines?.length) patch.progress = lines.slice(-40)
    if (shuttingDown) return
    const ok = await save(row.id, patch)
    if (patch.status === 'done' && ok) note(`${green('Done:')} ${prep.label}. ${prep.summary(patch.result)}`)
    else if (patch.status === 'failed') note(`${red('Failed:')} ${prep.label}. ${red(patch.error)}`)
  } finally {
    active.delete(row.id)
  }
}

async function pickUp(id, via) {
  if (!id || seen.has(id) || shuttingDown) return
  seen.add(id)
  const { data, error } = await supabase.from('requests').select('*').eq('id', id).maybeSingle()
  if (error) {
    seen.delete(id)
    return
  }
  if (!data || data.status !== 'waiting') return
  debug(`picked up ${id} via ${via}`)
  handleRequest(data).catch((e) => note(red(`Something went wrong: ${errText(e)}`)))
}

async function poll() {
  if (shuttingDown) return
  const { data, error } = await supabase
    .from('requests')
    .select('id')
    .eq('computer_id', cfg.computer_id)
    .eq('status', 'waiting')
    .order('created_at', { ascending: true })
    .limit(50)
  if (error || !data) return
  for (const r of data) await pickUp(r.id, 'poll')
}

const isBadLogin = (e) => e?.status === 400 && /invalid.login|invalid_credentials/i.test(`${e.code} ${e.message}`)

async function signIn() {
  for (let attempt = 1; ; attempt++) {
    const { error } = await supabase.auth.signInWithPassword({ email: cfg.email, password: cfg.password })
    if (!error) return
    if (isBadLogin(error)) {
      say(red(`This computer is no longer connected to ${owner}'s Bridge.`))
      say(`Ask ${owner} for a new install line to connect again.`)
      process.exit(1)
    }
    if (attempt === 1) say(yellow('Cannot reach Bridge right now. Trying again every 10 seconds. Press Ctrl-C to stop.'))
    await sleep(10_000)
  }
}

async function removedCheck() {
  const { error } = await supabase.auth.signInWithPassword({ email: cfg.email, password: cfg.password })
  if (error && !isBadLogin(error)) return
  if (!error) {
    const { data } = await supabase.from('computers').select('id').eq('id', cfg.computer_id)
    if (data?.length) return
  }
  say('')
  say(red(`${owner} removed this computer from Bridge, so Bridge is off now.`))
  say('To connect again, ask for a new install line.')
  await shutdown(1, true)
}

async function heartbeat(first = false) {
  if (shuttingDown) return
  const patch = { last_seen_at: nowIso() }
  if (first) Object.assign(patch, { name: oneLine(cfg.name || defaultName(), 80), platform: platformLabel(), home_dir: HOME, version: VERSION })
  const { data, error } = await supabase.from('computers').update(patch).eq('id', cfg.computer_id).select('id')
  if (error) {
    if (!offline) {
      offline = true
      note(yellow('Lost the connection to Bridge. Trying again...'))
    }
    return
  }
  if (offline) {
    offline = false
    note(green('Connected again.'))
    poll()
  }
  if (!data?.length) await removedCheck()
}

// Marks jobs that were cut off (for example by a crash) as failed, once they are past their time limit.
async function sweepStale() {
  const { data } = await supabase.from('requests').select('id, kind, input, decided_at').eq('computer_id', cfg.computer_id).eq('status', 'running')
  for (const r of data || []) {
    if (active.has(r.id) || !r.decided_at) continue
    const limit = r.kind === 'claude' ? clampSecs(r.input?.timeout, 900, 3600) : r.kind === 'run' ? clampSecs(r.input?.timeout, 120, 900) : 600
    if (serverNow() - Date.parse(r.decided_at) < (limit + 60) * 1000) continue
    await supabase
      .from('requests')
      .update({ status: 'failed', error: 'Bridge stopped on that computer before this finished.', finished_at: nowIso() })
      .eq('id', r.id)
      .eq('status', 'running')
  }
}

async function measureClock() {
  try {
    const t0 = Date.now()
    const res = await fetch(`${cfg.supabase_url}/auth/v1/health`, { headers: { apikey: cfg.supabase_key }, signal: AbortSignal.timeout(5000) })
    const t1 = Date.now()
    const server = Date.parse(res.headers.get('date') || '')
    if (!Number.isFinite(server)) return
    const offset = server + 500 - (t0 + t1) / 2
    if (Math.abs(offset) > 5000) clockOffset = offset
    debug(`clock offset ${Math.round(offset)} ms`)
  } catch {}
}

async function newerVersion() {
  try {
    const res = await fetch(`${DOWNLOADS}/version.json`, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return null
    const v = String((await res.json())?.version || '')
    return isNewer(v, VERSION) ? v : null
  } catch {
    return null
  }
}

function listen() {
  supabase
    .channel(`bridge-${cfg.computer_id}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'requests', filter: `computer_id=eq.${cfg.computer_id}` },
      (msg) => pickUp(msg?.new?.id, 'realtime'),
    )
    .subscribe((status, err) => {
      debug(`realtime ${status}${err ? `: ${errText(err)}` : ''}`)
      if (status === 'SUBSCRIBED') poll()
    })
}

async function shutdown(code = 0, quiet = false) {
  if (shuttingDown) return
  shuttingDown = true
  clearInterval(beatTimer)
  clearInterval(pollTimer)
  if (!quiet) {
    say('')
    say('Turning Bridge off...')
  }
  try {
    popupChild?.kill()
  } catch {}
  const now = nowIso()
  const children = []
  const jobs = [...active].map(([id, a]) => {
    if (a.state === 'running') {
      if (a.child) {
        killTree(a.child, 'SIGTERM')
        children.push(a.child)
      }
      return supabase.from('requests').update({ status: 'failed', error: 'Bridge was turned off on that computer before this finished.', finished_at: now }).eq('id', id)
    }
    return supabase.from('requests').update({ status: 'denied', approval: 'denied', decided_at: now }).eq('id', id).eq('status', 'waiting')
  })
  if (supabase) {
    await Promise.race([Promise.allSettled(jobs), sleep(4000)])
    await Promise.race([supabase.removeAllChannels().catch(() => {}), sleep(1500)])
    await Promise.race([supabase.auth.signOut({ scope: 'local' }).catch(() => {}), sleep(2000)])
  }
  for (const c of children) killTree(c, 'SIGKILL')
  say('Bridge is off.')
  process.exit(code)
}

async function start(flags) {
  cfg = readConfig()
  if (!cfg?.computer_id || !cfg.email || !cfg.password || !cfg.supabase_url || !cfg.supabase_key) {
    say('This computer has not joined Bridge yet.')
    say('Ask for an install line, or run: bridge join CODE')
    process.exit(1)
  }
  owner = oneLine(cfg.owner_name || 'Someone', 60)
  approveMode = flags.approve === 'terminal' ? 'terminal' : 'popup'
  supabase = createClient(cfg.supabase_url, cfg.supabase_key, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  })

  let signals = 0
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      if (++signals > 1) process.exit(130)
      shutdown(0)
    })
  }
  process.on('unhandledRejection', (e) => note(red(`Something went wrong: ${errText(e)}`)))

  const [newer] = await Promise.all([newerVersion(), signIn(), measureClock()])
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && !shuttingDown) setTimeout(() => removedCheck(), 0)
  })
  await heartbeat(true)
  if (shuttingDown) return

  const name = oneLine(cfg.name || defaultName(), 80)
  say('')
  say(bold(`Bridge ${VERSION}`))
  if (newer) say(yellow(`A newer Bridge (${newer}) is ready. To update, run the install line again.`))
  say(`Connected to ${bold(`${owner}'s AI`)} as ${bold(name)}.`)
  say(
    `${green('Bridge is on.')} ` +
      (approveMode === 'terminal' ? 'Each request will be asked here in this window.' : 'Each request shows a popup, and you decide.'),
  )
  say('Leave this window open. Close it or press Ctrl-C to turn Bridge off.')
  if (isAlways()) say(yellow(`Always allow is on, so ${owner}'s AI does not have to ask. To turn it off, run: ${selfCommand('reset')}`))
  else say(dim(`If you choose Always allow and change your mind, run: ${selfCommand('reset')}`))
  say('')

  listen()
  await poll()
  sweepStale().catch(() => {})
  beatTimer = setInterval(() => heartbeat().catch(() => {}), HEARTBEAT_MS)
  pollTimer = setInterval(() => poll().catch(() => {}), POLL_MS)
}

// ---------- commands ----------

const HELP = `Bridge ${VERSION}
Lets someone's AI ask this computer for files, commands, or a screenshot. You approve each request.

  bridge join CODE     Connect this computer with an invite code, then start Bridge
  bridge               Start Bridge (same as: bridge run)
  bridge reset         Turn Always allow off
  bridge forget        Delete this computer's Bridge sign-in
  bridge version       Show the version
  bridge help          Show this help

Options:
  --approve terminal   Ask in this window instead of a popup
  --name NAME          The name others see for this computer (join only)
  --person NAME        Your name (join only)`

function parseArgs(argv) {
  const out = { cmd: undefined, args: [], flags: {} }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const m = /^--(approve|name|person)(?:=(.*))?$/.exec(a)
    if (m) out.flags[m[1]] = m[2] !== undefined ? m[2] : (argv[++i] ?? '')
    else if (a === '-h' || a === '--help') out.cmd ??= 'help'
    else if (a === '-v' || a === '--version') out.cmd ??= 'version'
    else if (out.cmd === undefined) out.cmd = a
    else out.args.push(a)
  }
  return out
}

async function cmdJoin(code, flags) {
  const raw = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!raw) {
    say(red('Add the invite code, like this: bridge join ABCD-EFGH'))
    process.exit(1)
  }
  const name = oneLine(flags.name || defaultName(), 80)
  const person = oneLine(flags.person || defaultPerson(), 80)
  say(`Joining with code ${raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw}...`)
  let res
  try {
    res = await fetch(`${SITE}/api/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: raw, name, person, platform: platformLabel(), home_dir: HOME, version: VERSION }),
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    say(red('Could not reach Bridge. Check the internet connection and try again.'))
    process.exit(1)
  }
  let data = {}
  try {
    data = await res.json()
  } catch {}
  if (!res.ok) {
    say(red(typeof data.error === 'string' && data.error ? data.error : `Joining did not work (error ${res.status}). Try again.`))
    process.exit(1)
  }
  if (!data.computer_id || !data.email || !data.password || !data.supabase_url || !data.supabase_key) {
    say(red('Bridge sent an answer this helper does not understand. Run the install line again.'))
    process.exit(1)
  }
  writeConfig({ ...data, name, always: false, joined_at: nowIso() })
  const who = oneLine(data.owner_name || '', 60)
  say(green(who ? `This computer joined ${who}'s Bridge as ${name}.` : `This computer joined Bridge as ${name}.`))
  await start(flags)
}

function cmdReset() {
  if (!setAlways(false)) {
    say('This computer has not joined Bridge, so there is nothing to reset.')
    return
  }
  say(`${green('Always allow is off.')} Every request will ask you again.`)
}

function cmdForget() {
  if (!fs.existsSync(CONFIG_FILE)) {
    say('This computer has no Bridge sign-in to forget.')
    return
  }
  fs.rmSync(CONFIG_FILE, { force: true })
  say(green('Done. This computer forgot its Bridge sign-in.'))
  say('If Bridge is still open in another window, close it. To connect again, use a new install line.')
}

async function cmdPopupTest(seconds) {
  const s = clampSecs(seconds, 10, 120)
  const text = `This is a test popup from Bridge. Nothing happens whatever you click.\n\nIt closes by itself after ${s} seconds.`
  const answer = await guiPopup(text, false, s)
  say(answer ? `Popup answer: ${answer}` : 'Could not show a popup on this computer.')
}

async function main() {
  const { cmd, args, flags } = parseArgs(process.argv.slice(2))
  if (flags.approve !== undefined && flags.approve !== 'terminal' && flags.approve !== 'popup') {
    say(red('Use --approve terminal to answer in this window, or leave it out to get popups.'))
    process.exit(1)
  }
  switch (cmd) {
    case 'join':
      return cmdJoin(args[0], flags)
    case undefined:
    case 'run':
    case 'start':
      return start(flags)
    case 'reset':
      return cmdReset()
    case 'forget':
      return cmdForget()
    case 'version':
      return say(`Bridge ${VERSION}`)
    case 'help':
      return say(HELP)
    case 'popup-test':
      return cmdPopupTest(args[0])
    default:
      say(red(`Unknown command: ${cmd}`))
      say('')
      say(HELP)
      process.exit(1)
  }
}

if (!process.env.BRIDGE_TEST_IMPORT) {
  main().catch((e) => {
    say(red(`Bridge stopped because of a problem: ${errText(e)}`))
    process.exit(1)
  })
}

// For the offline tests only.
export const _test = {
  touchesSecret, expand, tilde, clipBlock, clean, oneLine, imageSize, isText, tailLines, describeTool, claudeParser,
  mimeOf, safeName, isNewer, parseArgs, popupText: (prep, reason, ownerName) => ((owner = ownerName), popupText(prep, reason)),
  KINDS, runCommand, claudeEnv, guiPopup, selfCommand, platformLabel, defaultName, defaultPerson,
  handleRequest, setSupabase: (s, c) => ((supabase = s), (cfg = c)), setApprove: (m) => (approveMode = m),
}
