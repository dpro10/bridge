// End-to-end test for the Bridge helper against the real Supabase project and the live join API.
// It makes a throwaway owner, joins a helper running in a scratch HOME, sends real requests,
// answers the terminal prompts, checks every row and upload, then deletes everything it made.
//
// Usage: node helper/test/e2e.mjs [--quick] [--bin PATH] [--scratch DIR] [--real-claude] [--verbose]

import { createClient } from '@supabase/supabase-js'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { makePngBuffer } from './png.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined)
const QUICK = flag('--quick')
const VERBOSE = flag('--verbose')
const BIN = opt('--bin')
const SITE = process.env.BRIDGE_SITE || 'https://bridgeai-app.vercel.app'
const SCRATCH = path.resolve(opt('--scratch') || '/private/tmp/claude-501/s/860138763806/scratchpad/bridge-helper')
const FINAL = new Set(['done', 'failed', 'denied', 'expired'])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Read .env.local without printing anything from it.
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, '.env.local'), 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '').trim()]),
)
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${String(detail).slice(0, 600)})` : ''}`)
}

const run = `${Date.now()}`
const base = path.join(SCRATCH, `e2e-${run}`)
const home = path.join(base, 'home')
const fakeBin = path.join(base, 'fakebin')
const fakeLog = path.join(base, 'fakelog')
fs.mkdirSync(home, { recursive: true })
fs.mkdirSync(fakeBin, { recursive: true })
fs.mkdirSync(fakeLog, { recursive: true })

let ownerId = null
let computerId = null
let helper = null
const requestIds = []

async function cleanup() {
  if (helper && helper.exitCode === null) helper.kill('SIGKILL')
  for (const id of requestIds) {
    const { data } = await admin.storage.from('transfers').list(id)
    if (data?.length) await admin.storage.from('transfers').remove(data.map((f) => `${id}/${f.name}`))
  }
  if (computerId) {
    const { data } = await admin.from('computers').select('device_user').eq('id', computerId).maybeSingle()
    if (data?.device_user) await admin.auth.admin.deleteUser(data.device_user)
  }
  if (ownerId) await admin.auth.admin.deleteUser(ownerId)
}

let out = ''
let pos = 0
async function waitFor(re, ms = 20_000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    const m = re.exec(out.slice(pos))
    if (m) {
      pos += m.index + m[0].length
      return m
    }
    if (helper.exitCode !== null) throw new Error(`helper exited (${helper.exitCode}) while waiting for ${re}`)
    await sleep(25)
  }
  throw new Error(`timed out waiting for ${re}`)
}

// Waits for the terminal prompt, answers it, and says whether it offered Always allow.
async function answer(key) {
  const m = await waitFor(/Allow\? \[y\] once {2}(\[a\] always {2})?\[N\] no: /)
  helper.stdin.write(`${key}\n`)
  return { offeredAlways: !!m[1] }
}

async function send(kind, input, reason = 'Testing the Bridge helper.', extra = {}) {
  const t0 = Date.now()
  const { data, error } = await admin
    .from('requests')
    .insert({ owner_id: ownerId, computer_id: computerId, kind, input, reason, ...extra })
    .select('id')
    .single()
  if (error) throw new Error(`insert failed: ${error.message}`)
  requestIds.push(data.id)
  return { id: data.id, t0 }
}

async function settle(id, ms = 30_000, onRow) {
  const t0 = Date.now()
  for (;;) {
    const { data } = await admin.from('requests').select('*').eq('id', id).single()
    onRow?.(data)
    if (FINAL.has(data.status)) return { row: data, at: Date.now() }
    if (Date.now() - t0 > ms) return { row: data, at: Date.now(), timedOut: true }
    await sleep(40)
  }
}

const readConfig = () => JSON.parse(fs.readFileSync(path.join(home, '.bridge', 'computer.json'), 'utf8'))

try {
  // ---------- owner and invite ----------
  const email = `test-helper-${randomBytes(4).toString('hex')}@bridge.invalid`
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password: randomBytes(24).toString('base64url'), email_confirm: true })
  if (ue) throw ue
  ownerId = u.user.id
  const { error: oe } = await admin.from('owners').insert({ id: ownerId, name: 'Helper Test' })
  if (oe) throw oe
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const code = Array.from(randomBytes(8), (b) => alphabet[b % alphabet.length]).join('')
  const { error: ie } = await admin.from('invites').insert({ code, owner_id: ownerId })
  if (ie) throw ie

  // A fake `claude` that prints stream-json, first on PATH, so no real Claude job runs.
  fs.writeFileSync(
    path.join(fakeBin, 'claude'),
    `#!/bin/sh
printf '%s\\n' "$@" > "${fakeLog}/args.txt"
pwd > "${fakeLog}/cwd.txt"
cat > "${fakeLog}/stdin.txt"
echo '{"type":"system","subtype":"init","session_id":"fake-1"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Looking around."},{"type":"tool_use","name":"Bash","input":{"command":"ls -la"}}]}}'
sleep 1.3
echo "{\\"type\\":\\"assistant\\",\\"message\\":{\\"content\\":[{\\"type\\":\\"tool_use\\",\\"name\\":\\"Read\\",\\"input\\":{\\"file_path\\":\\"$PWD/notes.txt\\"}}]}}"
sleep 1.3
echo "{\\"type\\":\\"assistant\\",\\"message\\":{\\"content\\":[{\\"type\\":\\"tool_use\\",\\"name\\":\\"Edit\\",\\"input\\":{\\"file_path\\":\\"$PWD/notes.txt\\"}},{\\"type\\":\\"tool_use\\",\\"name\\":\\"Write\\",\\"input\\":{\\"file_path\\":\\"$PWD/new.md\\"}}]}}"
sleep 0.3
echo '{"type":"result","subtype":"success","is_error":false,"num_turns":4,"result":"Finished the fake job.","session_id":"fake-1","total_cost_usd":0.0042}'
`,
    { mode: 0o755 },
  )

  // ---------- start and join ----------
  const cmd = BIN ? [path.resolve(BIN)] : [process.execPath, path.join(ROOT, 'helper', 'bridge.mjs')]
  const args = ['join', `${code.slice(0, 4)}-${code.slice(4)}`, '--approve', 'terminal', '--name', 'Helper Test Mac', '--person', 'Test Person']
  helper = spawn(cmd[0], [...cmd.slice(1), ...args], {
    env: { ...process.env, HOME: home, BRIDGE_SITE: SITE, NO_COLOR: '1', BRIDGE_DEBUG: '1', PATH: `${fakeBin}:${process.env.PATH}` },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  helper.stdout.on('data', (b) => {
    out += b
    if (VERBOSE) process.stdout.write(`  | ${String(b).replace(/\n(?!$)/g, '\n  | ')}`)
  })
  helper.stderr.on('data', (b) => {
    out += b
    if (VERBOSE) process.stdout.write(`  ! ${b}`)
  })
  const tJoin = Date.now()
  await waitFor(/Bridge is on\./, 45_000)
  check('joins with the live API and starts', true)
  console.log(`      join to ready: ${((Date.now() - tJoin) / 1000).toFixed(1)} s`)
  const cfg = readConfig()
  computerId = cfg.computer_id
  const mode = (fs.statSync(path.join(home, '.bridge', 'computer.json')).mode & 0o777).toString(8)
  check('config saved with mode 600 and always false', mode === '600' && cfg.always === false && !!cfg.email && !!cfg.password && cfg.owner_name === 'Helper Test', `mode ${mode}`)
  check('start text', /Connected to Helper Test's AI as Helper Test Mac\./.test(out) && /Leave this window open\. Close it or press Ctrl-C to turn Bridge off\./.test(out))
  const { data: comp } = await admin.from('computers').select('*').eq('id', computerId).single()
  check(
    'computer row filled in',
    comp.name === 'Helper Test Mac' && comp.person === 'Test Person' && /^macOS /.test(comp.platform || '') && comp.home_dir === home && comp.version === '0.1.0' && Date.now() - Date.parse(comp.last_seen_at) < 60_000,
    JSON.stringify(comp),
  )

  // ---------- run, allowed once ----------
  {
    const { id } = await send('run', { command: 'echo hello-bridge; echo oops 1>&2; pwd', timeout: 30 })
    const a = await answer('y')
    const { row } = await settle(id)
    const r = row.result || {}
    check('run allowed once', a.offeredAlways && row.status === 'done' && row.approval === 'once' && r.exit_code === 0 && /hello-bridge/.test(r.output) && /oops/.test(r.output) && r.cwd === home && !!row.decided_at && !!row.finished_at, JSON.stringify(row))
  }

  if (!QUICK) {
    // ---------- deny ----------
    {
      const { id } = await send('run', { command: 'echo nope > denied.txt' })
      await answer('n')
      const { row } = await settle(id)
      check('run denied', row.status === 'denied' && row.approval === 'denied' && !fs.existsSync(path.join(home, 'denied.txt')), JSON.stringify(row))
    }
    // ---------- timeout ----------
    {
      const { id } = await send('run', { command: 'echo start; sleep 32.3; echo never', timeout: 2 })
      await answer('y')
      const { row } = await settle(id)
      const r = row.result || {}
      const left = spawnSync('pgrep', ['-f', 'sleep 32.3'], { encoding: 'utf8' }).stdout.trim()
      check('run timeout', row.status === 'done' && r.signal === 'SIGTERM' && /start/.test(r.output) && !/never/.test(r.output) && r.seconds < 6 && !left, JSON.stringify(r))
    }
    // ---------- read text ----------
    fs.writeFileSync(path.join(home, 'notes.txt'), 'Hello from the test\nSecond line\n')
    {
      const { id } = await send('read', { path: '~/notes.txt' })
      await answer('y')
      const { row } = await settle(id)
      const r = row.result || {}
      check('read text', row.status === 'done' && r.text === 'Hello from the test\nSecond line\n' && r.mime === 'text/plain' && r.size === 32 && r.name === 'notes.txt' && r.path === path.join(home, 'notes.txt'), JSON.stringify(r))
    }
    // ---------- read image (upload) ----------
    const png = makePngBuffer(64, 40)
    fs.writeFileSync(path.join(home, 'pixel art.png'), png)
    {
      const { id } = await send('read', { path: 'pixel art.png' })
      await answer('y')
      const { row } = await settle(id)
      const r = row.result || {}
      const { data: blob } = await admin.storage.from('transfers').download(r.storage_path || 'none')
      const same = blob ? Buffer.from(await blob.arrayBuffer()).equals(png) : false
      check('read image uploads', row.status === 'done' && r.storage_path === `${id}/pixel_art.png` && r.mime === 'image/png' && r.size === png.length && same && r.text === undefined, JSON.stringify(r))
    }
    // ---------- read big text (upload) ----------
    fs.writeFileSync(path.join(home, 'big.log'), 'log line\n'.repeat(25_000))
    {
      const { id } = await send('read', { path: '~/big.log' })
      await answer('y')
      const { row } = await settle(id)
      const r = row.result || {}
      check('read big text uploads', row.status === 'done' && r.storage_path === `${id}/big.log` && r.size === 225_000 && r.text === undefined, JSON.stringify(r))
    }
    // ---------- list ----------
    const stuff = path.join(home, 'stuff')
    fs.mkdirSync(path.join(stuff, 'b-folder'), { recursive: true })
    fs.mkdirSync(path.join(stuff, 'a-folder'))
    fs.writeFileSync(path.join(stuff, 'z.txt'), 'zz')
    fs.writeFileSync(path.join(stuff, 'c.txt'), 'c')
    fs.symlinkSync(path.join(home, 'notes.txt'), path.join(stuff, 'link-to-notes'))
    {
      const { id } = await send('list', { path: '~/stuff' })
      await answer('y')
      const { row } = await settle(id)
      const r = row.result || {}
      const names = (r.entries || []).map((e) => `${e.name}:${e.type}:${e.size === null ? 'null' : e.size}`)
      check(
        'list',
        row.status === 'done' && r.total === 5 && r.truncated === false && JSON.stringify(names) === JSON.stringify(['a-folder:folder:null', 'b-folder:folder:null', 'c.txt:file:1', `link-to-notes:link:${fs.lstatSync(path.join(stuff, 'link-to-notes')).size}`, 'z.txt:file:2']),
        JSON.stringify(r),
      )
    }
    // ---------- write ----------
    {
      const { id } = await send('write', { path: '~/out/new.txt', content: 'written by the test', overwrite: false })
      await answer('y')
      const { row } = await settle(id)
      const r = row.result || {}
      check('write new file', row.status === 'done' && r.created === true && r.bytes === 19 && fs.readFileSync(path.join(home, 'out/new.txt'), 'utf8') === 'written by the test', JSON.stringify(row))
    }
    {
      const { id } = await send('write', { path: '~/out/new.txt', content: 'second', overwrite: false })
      await answer('y')
      const { row } = await settle(id)
      check('write refuses to replace', row.status === 'failed' && row.error === 'That file already exists. Ask again with overwrite to replace it.' && fs.readFileSync(path.join(home, 'out/new.txt'), 'utf8') === 'written by the test', JSON.stringify(row))
    }
    {
      const { id } = await send('write', { path: '~/out/new.txt', content: 'second', overwrite: true })
      await answer('y')
      const { row } = await settle(id)
      check('write overwrite', row.status === 'done' && row.result?.created === false && fs.readFileSync(path.join(home, 'out/new.txt'), 'utf8') === 'second', JSON.stringify(row))
    }
    // ---------- secret place ----------
    fs.mkdirSync(path.join(home, '.ssh'), { recursive: true })
    fs.writeFileSync(path.join(home, '.ssh', 'config'), 'Host test\n')
    {
      const { id } = await send('read', { path: '~/.ssh/config' })
      const a = await answer('n')
      const { row } = await settle(id)
      check('secret place offers only Deny and Allow once', !a.offeredAlways && row.status === 'denied', JSON.stringify(row))
    }
    // ---------- expired ----------
    {
      const before = out.length
      const { id } = await send('run', { command: 'echo too-late' }, 'Old request', { created_at: new Date(Date.now() - 4 * 60_000).toISOString() })
      const { row } = await settle(id, 15_000)
      check('old request expires without a prompt', row.status === 'expired' && !/Allow\?/.test(out.slice(before)), JSON.stringify(row))
    }
    // ---------- malformed ----------
    {
      const { id } = await send('run', { cwd: '~' })
      const { row } = await settle(id, 15_000)
      check('request without a command fails at once', row.status === 'failed' && row.error === 'The request did not include a command.', JSON.stringify(row))
    }
    // ---------- screen ----------
    {
      const { id } = await send('screen', {})
      await answer('y')
      const { row } = await settle(id, 45_000)
      const r = row.result || {}
      if (row.status === 'done') {
        const { data: blob } = await admin.storage.from('transfers').download(r.storage_path || 'none')
        check('screen uploads a jpeg at most 1568 px', r.storage_path === `${id}/screen.jpg` && r.mime === 'image/jpeg' && Math.max(r.width, r.height) <= 1568 && r.size > 1000 && blob?.size === r.size, JSON.stringify(r))
      } else {
        check('screen fails with the permission message', row.status === 'failed' && row.error.startsWith('Screen recording is off for this terminal app.'), JSON.stringify(row))
      }
      console.log(`      screen: ${row.status}${row.status === 'done' ? ` ${r.width}x${r.height} ${r.size} bytes` : `: ${row.error}`}`)
    }
    // ---------- claude (fake) ----------
    {
      const { id } = await send('claude', { task: 'Tidy the notes file.', cwd: '~' })
      await answer('y')
      let liveProgress = 0
      const { row } = await settle(id, 30_000, (r) => {
        if (r.status === 'running') liveProgress = Math.max(liveProgress, (r.progress || []).length)
      })
      const r = row.result || {}
      const argsSeen = fs.readFileSync(path.join(fakeLog, 'args.txt'), 'utf8').trim().split('\n')
      check(
        'claude job (fake claude)',
        row.status === 'done' && r.output === 'Finished the fake job.' && r.turns === 4 && r.cost_usd === 0.0042 && r.session_id === 'fake-1' && fs.readFileSync(path.join(fakeLog, 'stdin.txt'), 'utf8') === 'Tidy the notes file.' && argsSeen.includes('bypassPermissions'),
        JSON.stringify(row),
      )
      check('claude progress is live and final', liveProgress >= 1 && JSON.stringify(row.progress) === JSON.stringify(['Looking around.', 'Running: ls -la', 'Reading notes.txt', 'Editing notes.txt', 'Writing new.md']), `live=${liveProgress} final=${JSON.stringify(row.progress)}`)
    }
  }

  // ---------- Always allow ----------
  {
    const { id } = await send('list', { path: '~' })
    await answer('a')
    const { row } = await settle(id)
    check('Always allow chosen', row.status === 'done' && row.approval === 'always' && readConfig().always === true, JSON.stringify(row))
  }
  {
    const timings = []
    for (let i = 0; i < 5; i++) {
      const { id, t0 } = await send('run', { command: `echo auto-${i}` })
      const { row, at } = await settle(id, 20_000)
      timings.push({ wall: at - t0, db: Date.parse(row.finished_at) - Date.parse(row.created_at), ok: row.status === 'done' && row.approval === 'auto' && row.result?.output === `auto-${i}\n` })
    }
    const before = out.length
    check('auto approval with no prompt', timings.every((t) => t.ok) && !/Allow\?/.test(out.slice(before)), JSON.stringify(timings))
    const walls = timings.map((t) => t.wall).sort((a, b) => a - b)
    const dbs = timings.map((t) => t.db).sort((a, b) => a - b)
    console.log(`      auto run, insert to done (seen by the test, polling every 40 ms): median ${walls[2]} ms, min ${walls[0]} ms, max ${walls[4]} ms`)
    console.log(`      auto run, created_at to finished_at (database vs helper clock): median ${dbs[2]} ms, min ${dbs[0]} ms, max ${dbs[4]} ms`)
    const viaRealtime = (out.match(/via realtime/g) || []).length
    console.log(`      requests picked up via realtime: ${viaRealtime}, via poll: ${(out.match(/via poll/g) || []).length}`)
  }

  if (!QUICK) {
    // A secret place still asks while Always allow is on.
    {
      const { id } = await send('read', { path: '~/.ssh/config' })
      const a = await answer('y')
      const { row } = await settle(id)
      check('secret place asks even with Always allow', !a.offeredAlways && row.status === 'done' && row.approval === 'once' && row.result?.text === 'Host test\n', JSON.stringify(row))
    }
    // Live progress for a run.
    {
      const { id } = await send('run', { command: 'for i in 1 2 3 4 5 6; do echo step $i; sleep 0.5; done' })
      let live = 0
      const { row } = await settle(id, 20_000, (r) => {
        if (r.status === 'running') live = Math.max(live, (r.progress || []).length)
      })
      check('run progress is live', row.status === 'done' && live >= 1 && row.progress?.at(-1) === 'step 6', `live=${live} final=${JSON.stringify(row.progress)}`)
    }
    // bridge reset from another window turns Always allow off for the running helper.
    {
      const cmd2 = BIN ? [path.resolve(BIN)] : [process.execPath, path.join(ROOT, 'helper', 'bridge.mjs')]
      const r = spawnSync(cmd2[0], [...cmd2.slice(1), 'reset'], { env: { ...process.env, HOME: home, NO_COLOR: '1' }, encoding: 'utf8' })
      check('bridge reset', r.status === 0 && /Always allow is off\./.test(r.stdout) && readConfig().always === false, r.stdout + r.stderr)
      const { id } = await send('run', { command: 'echo after-reset' })
      await answer('n')
      const { row } = await settle(id)
      check('asks again after reset', row.status === 'denied', JSON.stringify(row))
    }
  }

  // ---------- Ctrl-C ----------
  {
    const exited = new Promise((r) => helper.once('exit', (code) => r(code)))
    helper.kill('SIGINT')
    const code = await Promise.race([exited, sleep(10_000).then(() => 'timeout')])
    check('Ctrl-C signs out and exits', code === 0 && /Bridge is off\./.test(out), `exit ${code}`)
  }
} catch (e) {
  check('test run finished', false, e?.stack || e)
  console.log('\n----- helper output -----\n' + out.slice(-4000))
} finally {
  await cleanup()
  const { data: left } = await admin.from('owners').select('id').eq('id', ownerId || '00000000-0000-0000-0000-000000000000')
  console.log(`Cleanup: test owner removed = ${!left?.length}`)
}

const bad = results.filter((r) => !r.ok)
console.log(`\n${results.length - bad.length} passed, ${bad.length} failed`)
process.exit(bad.length ? 1 : 0)
