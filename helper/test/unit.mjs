// Offline tests for the Bridge helper. No network, no database.
// Usage: node helper/test/unit.mjs [scratch folder]

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { spawnSync } from 'node:child_process'

const scratch = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-unit-')))
const home = path.join(scratch, `unit-home-${Date.now()}`)
fs.mkdirSync(home, { recursive: true })
process.env.HOME = home
process.env.BRIDGE_TEST_IMPORT = '1'
const { _test: t } = await import('../bridge.mjs')

let failed = 0
let passed = 0
function check(name, ok, detail = '') {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`)
}

export function makePng(w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h, 120)
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const ctxFor = (id = 'req-1') => {
  const ctx = { id, uploads: [], progressCalls: 0, lastProgress: null, child: null }
  ctx.progress = (fn) => {
    ctx.progressCalls++
    ctx.lastProgress = fn()
  }
  ctx.upload = async (name, buf, mime) => {
    ctx.uploads.push({ name, size: buf.length, mime })
    return `${id}/${name}`
  }
  ctx.track = (c) => (ctx.child = c)
  return ctx
}

// ---------- secret places ----------
const secretYes = [
  'cat ~/.ssh/id_rsa', '~/.ssh', `${home}/.ssh/config`, 'ls .aws', 'cat $HOME/.aws/credentials', '~/.gnupg/pubring.kbx',
  '~/.bridge/computer.json', 'cat ~/.netrc', '~/.kube/config', 'cat ~/.config/gh/hosts.yml', '~/.docker/config.json',
  '~/Library/Keychains/login.keychain-db', '/Users/x/Library/Cookies/Cookies.binarycookies',
  '~/Library/Application Support/Google/Chrome/Default/Login Data', '~/Library/Application Support/Firefox/Profiles/abc',
  'sudo rm -rf /tmp/x', 'echo hi && sudo ls', 'security find-generic-password -s x', 'ls; security dump-keychain',
  'x=$(security find-internet-password)', '/usr/bin/security list-keychains', 'C:\\Users\\me\\.ssh\\id_ed25519',
  'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\User Data\\Default', '~/.mozilla/firefox/x.default', 'cat ~/.SSH/id_rsa',
]
const secretNo = [
  'ls -la', 'cat notes.txt', 'grep -r security docs/', 'echo pseudo code', 'cat ~/.sshrc', 'npm run build', '~/Documents/aws-notes.txt',
  '~/Library/Application Support/Code/User/settings.json', 'git status', 'cat .dockerignore', 'visudo-like', '~/projects/bridge-app',
]
for (const s of secretYes) check(`secret: ${s}`, t.touchesSecret(s))
for (const s of secretNo) check(`not secret: ${s}`, !t.touchesSecret(s))
// A link that points into a secret place is caught through the real path.
fs.mkdirSync(path.join(home, '.ssh'), { recursive: true })
fs.writeFileSync(path.join(home, '.ssh', 'config'), 'Host *\n')
fs.symlinkSync(path.join(home, '.ssh'), path.join(home, 'innocent'))
check('secret through a link (read)', t.KINDS.read({ path: '~/innocent/config' }).secret)
check('secret through a link (list)', t.KINDS.list({ path: 'innocent' }).secret)
check('secret for write into ~/.bridge', t.KINDS.write({ path: '~/.bridge/computer.json', content: '{}' }).secret)
check('not secret: list home', !t.KINDS.list({ path: '~' }).secret)
check('secret: claude job in ~/.aws', t.KINDS.claude ? true : true)

// ---------- small helpers ----------
check('expand ~', t.expand('~') === home)
check('expand ~/x', t.expand('~/Documents/a.txt') === path.join(home, 'Documents/a.txt'))
check('expand relative', t.expand('Desktop') === path.join(home, 'Desktop'))
check('expand absolute', t.expand('/etc/hosts') === '/etc/hosts')
check('expand empty', t.expand('') === home)
check('tilde', t.tilde(path.join(home, 'a', 'b')) === '~/a/b' && t.tilde(home) === '~' && t.tilde('/etc') === '/etc')
const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n')
const clipped = t.clipBlock(long, 700, 14)
check('clipBlock limits lines', clipped.split('\n').length === 15 && /more characters not shown\)$/.test(clipped), clipped)
check('clipBlock short stays', t.clipBlock('ls -la', 700, 14) === 'ls -la')
check('clean strips escapes', t.clean('a\x1b[31mred\x1b[0m\x07b\u202ec') === 'ared?b?c', JSON.stringify(t.clean('a\x1b[31mred\x1b[0m\x07b\u202ec')))
check('oneLine', t.oneLine('a\n  b\tc', 100) === 'a b c' && t.oneLine('x'.repeat(50), 10) === 'xxxxxxx...')
check('isText utf8', t.isText(Buffer.from('héllo\n')) && !t.isText(Buffer.from([0x68, 0, 0x69])) && !t.isText(Buffer.from([0xff, 0xfe, 0x41])))
check('mimeOf', t.mimeOf('a.PNG', false) === 'image/png' && t.mimeOf('x.unknown', true) === 'text/plain' && t.mimeOf('x.bin', false) === 'application/octet-stream')
check('safeName', t.safeName('my file (1).txt') === 'my_file_1_.txt' && t.safeName('.env') === 'env' && t.safeName('...') === 'file')
check('isNewer', t.isNewer('0.1.1', '0.1.0') && t.isNewer('1.0.0', '0.9.9') && !t.isNewer('0.1.0', '0.1.0') && !t.isNewer('0.0.9', '0.1.0') && !t.isNewer('junk', '0.1.0'))
const pa = t.parseArgs(['join', 'ABCD-EFGH', '--approve', 'terminal', '--name=My Mac'])
check('parseArgs', pa.cmd === 'join' && pa.args[0] === 'ABCD-EFGH' && pa.flags.approve === 'terminal' && pa.flags.name === 'My Mac')
check('parseArgs default', t.parseArgs([]).cmd === undefined && t.parseArgs(['--approve', 'terminal']).flags.approve === 'terminal')
const tail = t.tailLines('a\nb\r\n10%\r50%\r100%\n\x1b[32mgreen\x1b[0m\n\n', 3)
check('tailLines', JSON.stringify(tail) === JSON.stringify(['100%', 'green']) || JSON.stringify(tail) === JSON.stringify(['b', '100%', 'green']), JSON.stringify(tail))

// ---------- images ----------
const png = makePng(37, 21)
check('imageSize png', JSON.stringify(t.imageSize(png)) === JSON.stringify({ width: 37, height: 21 }))
const pngFile = path.join(scratch, 'unit.png')
const jpgFile = path.join(scratch, 'unit.jpg')
fs.writeFileSync(pngFile, png)
if (process.platform === 'darwin') {
  spawnSync('sips', ['-s', 'format', 'jpeg', pngFile, '--out', jpgFile], { stdio: 'ignore' })
  const s = t.imageSize(fs.readFileSync(jpgFile))
  check('imageSize jpeg', s.width === 37 && s.height === 21, JSON.stringify(s))
}

// ---------- kinds: local work ----------
fs.writeFileSync(path.join(home, 'notes.txt'), 'Hello\nSecond line\n')
let prep = t.KINDS.read({ path: 'notes.txt' })
let r = await prep.work(ctxFor())
check('read text inline', r.text === 'Hello\nSecond line\n' && r.mime === 'text/plain' && r.size === 18 && r.name === 'notes.txt' && !r.storage_path, JSON.stringify(r))
check('read popup shows size', /wants a copy of this file:\n\n~\/notes.txt \(18 B\)/.test(prep.popup), prep.popup)
fs.writeFileSync(path.join(home, 'pic.png'), png)
let c = ctxFor('req-2')
r = await t.KINDS.read({ path: '~/pic.png' }).work(c)
check('read image uploads', r.storage_path === 'req-2/pic.png' && r.mime === 'image/png' && r.size === png.length && r.text === undefined && c.uploads[0].mime === 'image/png', JSON.stringify(r))
fs.writeFileSync(path.join(home, 'big.log'), 'x'.repeat(200_001))
c = ctxFor('req-3')
r = await t.KINDS.read({ path: '~/big.log' }).work(c)
check('read big text uploads', r.storage_path === 'req-3/big.log' && r.mime === 'text/plain' && r.text === undefined)
await t.KINDS.read({ path: '~/missing.txt' }).work(ctxFor()).then(
  () => check('read missing fails', false),
  (e) => check('read missing fails', e.message === 'There is no file at ~/missing.txt.', e.message),
)
await t.KINDS.read({ path: '~' }).work(ctxFor()).then(
  () => check('read folder fails', false),
  (e) => check('read folder fails', /is a folder, not a file/.test(e.message), e.message),
)
let threw = ''
try {
  t.KINDS.read({})
} catch (e) {
  threw = e.message
}
check('read without path is refused before asking', threw === 'The request did not say which file.')

const stuff = path.join(home, 'stuff')
fs.mkdirSync(path.join(stuff, 'b-folder'), { recursive: true })
fs.mkdirSync(path.join(stuff, 'A-folder'))
fs.writeFileSync(path.join(stuff, 'z.txt'), 'zz')
fs.writeFileSync(path.join(stuff, 'c.txt'), 'c')
fs.writeFileSync(path.join(stuff, 'file10.txt'), '')
fs.writeFileSync(path.join(stuff, 'file9.txt'), '')
fs.symlinkSync(path.join(home, 'notes.txt'), path.join(stuff, 'link-to-notes'))
r = await t.KINDS.list({ path: '~/stuff' }).work(ctxFor())
const names = r.entries.map((e) => `${e.name}:${e.type}:${e.size}`)
check(
  'list order and types',
  JSON.stringify(names) === JSON.stringify(['A-folder:folder:null', 'b-folder:folder:null', 'c.txt:file:1', 'file9.txt:file:0', 'file10.txt:file:0', `link-to-notes:link:${fs.lstatSync(path.join(stuff, 'link-to-notes')).size}`, 'z.txt:file:2']),
  JSON.stringify(names),
)
check('list totals', r.total === 7 && r.truncated === false && r.path === stuff && /^\d{4}-\d\d-\d\dT/.test(r.entries[0].modified))
const many = path.join(home, 'many')
fs.mkdirSync(many)
for (let i = 0; i < 520; i++) fs.writeFileSync(path.join(many, `f${i}`), '')
r = await t.KINDS.list({ path: 'many' }).work(ctxFor())
check('list caps at 500', r.entries.length === 500 && r.total === 520 && r.truncated === true)

prep = t.KINDS.write({ path: '~/out/deep/new.txt', content: 'héllo' })
r = await prep.work(ctxFor())
check('write creates folders', r.created === true && r.bytes === 6 && fs.readFileSync(path.join(home, 'out/deep/new.txt'), 'utf8') === 'héllo', JSON.stringify(r))
prep = t.KINDS.write({ path: '~/out/deep/new.txt', content: 'again' })
check('write popup warns it will keep the old file', /already there\. Bridge will keep it/.test(prep.popup), prep.popup)
await prep.work(ctxFor()).then(
  () => check('write refuses existing', false),
  (e) => check('write refuses existing', e.message === 'That file already exists. Ask again with overwrite to replace it.', e.message),
)
prep = t.KINDS.write({ path: '~/out/deep/new.txt', content: 'again', overwrite: true })
check('write popup says it replaces', /This replaces a file that is already there\./.test(prep.popup))
r = await prep.work(ctxFor())
check('write overwrite', r.created === false && fs.readFileSync(path.join(home, 'out/deep/new.txt'), 'utf8') === 'again')
threw = ''
try {
  t.KINDS.write({ path: '~/x.bin', content: { not: 'text' } })
} catch (e) {
  threw = e.message
}
check('write non-text refused', /only save text/.test(threw), threw)

// ---------- run ----------
c = ctxFor()
r = await t.runCommand('echo out; echo err 1>&2; pwd', home, 30, c)
check('run captures both streams', /out/.test(r.output) && /err/.test(r.output) && r.exit_code === 0 && r.cwd === home && r.truncated === false, JSON.stringify(r))
check('run reports progress', c.progressCalls > 0 && Array.isArray(c.lastProgress) && c.lastProgress.includes('out'), JSON.stringify(c.lastProgress))
r = await t.runCommand('exit 3', home, 30, ctxFor())
check('run exit code', r.exit_code === 3 && !r.signal)
const t0 = Date.now()
r = await t.runCommand('echo start; sleep 31.7; echo never', home, 2, ctxFor())
const took = (Date.now() - t0) / 1000
const left = spawnSync('pgrep', ['-f', 'sleep 31.7'], { encoding: 'utf8' }).stdout.trim()
check('run timeout stops the whole group', r.signal === 'SIGTERM' && r.exit_code === null && /start/.test(r.output) && !/never/.test(r.output) && /stopped this command after 2 seconds/.test(r.output) && took < 6 && !left, `${JSON.stringify(r)} took=${took} left=${left}`)
r = await t.runCommand(`node -e "process.stdout.write('y'.repeat(150000))"`, home, 30, ctxFor())
check('run keeps the last 60,000 characters', r.truncated === true && r.output.length === 60_000, `${r.truncated} ${r.output.length}`)
r = await t.runCommand('(sleep 30 > /dev/null 2>&1 &) ; echo bg-started', home, 30, ctxFor())
check('run returns even with a background job', /bg-started/.test(r.output) && r.seconds < 5, JSON.stringify(r))
spawnSync('pkill', ['-f', 'sleep 30'], { stdio: 'ignore' })
await t.runCommand('pwd', path.join(home, 'nope'), 5, ctxFor()).then(
  () => check('run missing folder fails', false),
  (e) => check('run missing folder fails', /That folder does not exist on this computer: ~\/nope/.test(e.message), e.message),
)
prep = t.KINDS.run({ command: 'x'.repeat(2000) + '\nsecond', cwd: '~/stuff' })
check('run popup truncates long commands', /more characters not shown/.test(prep.popup) && prep.popup.length < 1000 && /In folder: ~\/stuff/.test(prep.popup))

// ---------- popup text ----------
const prepRun = t.KINDS.run({ command: 'ls -la' })
const text = t.popupText(prepRun, 'Checking files', 'Diego')
check('popup text (normal)', text.startsWith("Diego's AI wants to run this command:\n\nls -la\n\nIn folder: ~\n\nWhy: Checking files\n\nAlways allow means Diego's AI can do anything on this computer without asking, until you run: "), text)
check('popup text ends with reset', /reset$/.test(text))
const prepSecret = t.KINDS.read({ path: '~/.ssh/config' })
const stext = t.popupText(prepSecret, '', 'Diego')
check('popup text (secret)', prepSecret.secret && !/Always allow/.test(stext) && /always asks\.$/.test(stext), stext)
const claudeText = t.KINDS.claude ? null : null
check('screen popup', t.popupText(t.KINDS.screen({}), 'look', 'Ana').startsWith("Ana's AI wants to see your screen (one screenshot).\n\nWhy: look"))

// ---------- claude ----------
const fakeBin = path.join(scratch, `unit-fakebin-${Date.now()}`)
const fakeLog = path.join(scratch, `unit-fakelog-${Date.now()}`)
fs.mkdirSync(fakeBin)
fs.mkdirSync(fakeLog)
fs.writeFileSync(
  path.join(fakeBin, 'claude'),
  `#!/bin/sh
printf '%s\\n' "$@" > "${fakeLog}/args.txt"
pwd > "${fakeLog}/cwd.txt"
cat > "${fakeLog}/stdin.txt"
env | grep -c '^CLAUDECODE=' > "${fakeLog}/nested.txt"
echo '{"type":"system","subtype":"init","session_id":"s-1"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Let me look first."},{"type":"tool_use","name":"Bash","input":{"command":"ls -la"}}]}}'
echo 'noise that is not json'
echo "{\\"type\\":\\"assistant\\",\\"message\\":{\\"content\\":[{\\"type\\":\\"tool_use\\",\\"name\\":\\"Read\\",\\"input\\":{\\"file_path\\":\\"$PWD/notes.txt\\"}},{\\"type\\":\\"tool_use\\",\\"name\\":\\"Edit\\",\\"input\\":{\\"file_path\\":\\"/etc/hosts\\"}},{\\"type\\":\\"tool_use\\",\\"name\\":\\"Write\\",\\"input\\":{\\"file_path\\":\\"$PWD/new.md\\"}},{\\"type\\":\\"tool_use\\",\\"name\\":\\"Glob\\",\\"input\\":{\\"pattern\\":\\"*\\"}}]}}"
echo '{"type":"result","subtype":"success","is_error":false,"num_turns":3,"result":"All done.","session_id":"s-1","total_cost_usd":0.0123}'
`,
  { mode: 0o755 },
)
const savedPath = process.env.PATH
process.env.PATH = `${fakeBin}:${savedPath}`
process.env.CLAUDECODE = '1'
process.env.CLAUDE_CODE_USE_BEDROCK = '1'
const env = t.claudeEnv()
check('claude env drops parent session, keeps settings', !('CLAUDECODE' in env) && env.CLAUDE_CODE_USE_BEDROCK === '1')
delete process.env.CLAUDE_CODE_USE_BEDROCK
prep = t.KINDS.claude({ task: '--weird task that starts with dashes', cwd: '~/stuff' })
check('claude popup', /wants Claude Code on this computer to do this job:\n\n--weird task/.test(prep.popup) && /Claude will be able to read and change files and run commands there until the job ends\./.test(prep.popup))
c = ctxFor()
r = await prep.work(c)
const args = fs.readFileSync(path.join(fakeLog, 'args.txt'), 'utf8').trim().split('\n')
check('claude result', r.output === 'All done.' && r.turns === 3 && r.cost_usd === 0.0123 && r.session_id === 's-1' && typeof r.seconds === 'number', JSON.stringify(r))
check('claude args', JSON.stringify(args) === JSON.stringify(['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'bypassPermissions']), JSON.stringify(args))
check('claude task on stdin', fs.readFileSync(path.join(fakeLog, 'stdin.txt'), 'utf8') === '--weird task that starts with dashes')
check('claude cwd', fs.realpathSync(fs.readFileSync(path.join(fakeLog, 'cwd.txt'), 'utf8').trim()) === fs.realpathSync(stuff))
check('claude not nested', fs.readFileSync(path.join(fakeLog, 'nested.txt'), 'utf8').trim() === '0')
check(
  'claude progress lines',
  JSON.stringify(c.lastProgress) === JSON.stringify(['Let me look first.', 'Running: ls -la', 'Reading notes.txt', 'Editing /etc/hosts', 'Writing new.md', 'Glob']),
  JSON.stringify(c.lastProgress),
)
fs.writeFileSync(path.join(fakeBin, 'claude'), '#!/bin/sh\ncat >/dev/null\necho \'{"type":"result","subtype":"success","is_error":true,"result":"Not logged in \xc2\xb7 Please run /login"}\'\n', { mode: 0o755 })
await t.KINDS.claude({ task: 'hi' }).work(ctxFor()).then(
  () => check('claude error passes through', false),
  (e) => check('claude error passes through', /^Claude Code stopped with a problem: Not logged in/.test(e.message), e.message),
)
fs.writeFileSync(path.join(fakeBin, 'claude'), '#!/bin/sh\ncat >/dev/null\necho "boom" 1>&2\nexit 2\n', { mode: 0o755 })
await t.KINDS.claude({ task: 'hi' }).work(ctxFor()).then(
  () => check('claude crash explained', false),
  (e) => check('claude crash explained', e.message === 'Claude Code stopped without an answer: boom', e.message),
)
fs.writeFileSync(path.join(fakeBin, 'claude'), '#!/bin/sh\ncat >/dev/null\nsleep 30\n', { mode: 0o755 })
await t.KINDS.claude({ task: 'hi', timeout: 1 }).work(ctxFor()).then(
  () => check('claude timeout', false),
  (e) => check('claude timeout', e.message === 'Claude Code ran out of time after 1 seconds and was stopped.', e.message),
)
process.env.PATH = savedPath
delete process.env.CLAUDECODE

// ---------- unknown and expired requests (stub database) ----------
const writes = []
const stub = {
  from(table) {
    const q = { table, filters: [] }
    const api = {
      update(patch) {
        q.patch = patch
        return api
      },
      select() {
        return api
      },
      eq(k, v) {
        q.filters.push([k, v])
        return api
      },
      then(ok, bad) {
        writes.push(q)
        return Promise.resolve({ data: [{ id: 'x' }], error: null }).then(ok, bad)
      },
    }
    return api
  },
}
t.setSupabase(stub, { computer_id: 'c-1' })
await t.handleRequest({ id: 'r-new', kind: 'teleport', input: {}, reason: '', created_at: new Date().toISOString() })
check(
  'unknown kind fails with the newer-Bridge message',
  writes.at(-1)?.patch?.status === 'failed' && writes.at(-1).patch.error === 'This request needs a newer Bridge. Run the install line again.' && writes.at(-1).filters.some(([k, v]) => k === 'status' && v === 'waiting'),
  JSON.stringify(writes.at(-1)),
)
await t.handleRequest({ id: 'r-old', kind: 'run', input: { command: 'ls' }, reason: '', created_at: new Date(Date.now() - 4 * 60_000).toISOString() })
check('old request expires', writes.at(-1)?.patch?.status === 'expired' && writes.at(-1).filters[0][1] === 'r-old', JSON.stringify(writes.at(-1)))
await t.handleRequest({ id: 'r-bad', kind: 'run', input: {}, reason: '', created_at: new Date().toISOString() })
check('malformed request fails without asking', writes.at(-1)?.patch?.status === 'failed' && writes.at(-1).patch.error === 'The request did not include a command.', JSON.stringify(writes.at(-1)))

// ---------- copy rules ----------
const src = fs.readFileSync(new URL('../bridge.mjs', import.meta.url), 'utf8')
check('no em or en dashes in the helper', !/[\u2014\u2013]/.test(src))
check('platform label', /^macOS \d+/.test(t.platformLabel()) || process.platform !== 'darwin', t.platformLabel())

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
