// Makes the copy of the helper that ships inside Bridge.app speak the app's language.
// Usage: node patch-helper.mjs <helper/bridge.mjs> <output.mjs>
//
// helper/bridge.mjs itself is not changed. Every change below only applies when the app starts
// the helper (it sets BRIDGE_APP=mac and BRIDGE_ICON); the command-line helper behaves as before.
// If the helper source no longer has one of the expected lines, this stops with an error, so a
// build never ships half-changed text.

import fs from 'node:fs'

const [src, out] = process.argv.slice(2)
if (!src || !out) {
  console.error('Usage: node patch-helper.mjs <helper/bridge.mjs> <output.mjs>')
  process.exit(64)
}
let code = fs.readFileSync(src, 'utf8')

if (code.includes('BRIDGE_APP')) {
  // The helper already knows about the app. Nothing to do.
  fs.writeFileSync(out, code)
  console.log('Helper already handles the app; copied as is.')
  process.exit(0)
}

const edits = [
  {
    why: 'know when the app runs the helper',
    find: "const DEBUG = !!process.env.BRIDGE_DEBUG\n",
    put: "const DEBUG = !!process.env.BRIDGE_DEBUG\nconst IN_APP = process.env.BRIDGE_APP === 'mac'\n",
  },
  {
    why: 'popup: point at the Stop Always allow button, not a terminal command',
    find: "until you run: ${selfCommand('reset')}`",
    put: "${IN_APP ? 'until you click Stop Always allow in the Bridge window' : `until you run: ${selfCommand('reset')}`}`",
  },
  {
    why: 'popup: show the Bridge icon instead of a generic one',
    find: "with icon ${secret ? 'caution' : 'note'}",
    put: "with icon ${secret ? 'caution' : IN_APP && process.env.BRIDGE_ICON ? '(POSIX file (system attribute \"BRIDGE_ICON\"))' : 'note'}",
  },
  {
    why: 'screenshot error: name the Bridge app, not the terminal',
    find: "'Screen recording is off for this terminal app.",
    put: "'Screen recording is off for ' + (IN_APP ? 'the Bridge app' : 'this terminal app') + '.",
  },
  {
    why: 'file error: name the Bridge app, not the terminal',
    find: "' The terminal app may need access in System Settings",
    put: "(IN_APP ? ' Bridge' : ' The terminal app') + ' may need access in System Settings",
  },
]

for (const e of edits) {
  const n = code.split(e.find).length - 1
  if (n !== 1) {
    console.error(`Could not ${e.why}: expected the line once in the helper, found it ${n} times.`)
    console.error(`Looked for: ${e.find}`)
    process.exit(1)
  }
  code = code.replace(e.find, () => e.put)
}

fs.writeFileSync(out, code)
console.log(`Patched helper written to ${out}`)
