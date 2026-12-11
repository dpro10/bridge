# Bridge for Mac

A real Mac app around the `bridge` helper, so the person joining never opens Terminal.

- Opens to **Join with a code** (type `ABCD-EFGH`, any case, dash optional), or starts at once if this Mac already joined (`~/.bridge/computer.json`).
- Links like `bridge://join/ABCD-EFGH` open the app and join with that code. If this Mac is already connected, it asks first.
- While on: who it is connected to, the live request log, **Stop Always allow** (runs `bridge reset`) and **Turn off** (quits).
- Every request still shows the helper's popup. The app brings it in front of its window and says when one is waiting.
- If a screenshot fails for lack of permission, the window shows a button to the Screen Recording settings.

Rules kept: Dock icon and a window at all times, nothing starts at login, and closing the window or quitting turns Bridge off. The helper runs under a small guardian (the app's own program in `--bridge-guard` mode) that turns it off if the app quits, crashes or is force quit.

## Build

```
apps/mac/build.sh               # build, sign, notarize, staple, zip, upload
apps/mac/build.sh --no-upload   # everything but the upload
apps/mac/build.sh --no-notarize # signed local build only
apps/mac/build.sh --adhoc       # unsigned-identity local build
apps/mac/build.sh --no-dmg      # skip the .dmg
```

Output goes to `apps/mac/build/` (`Bridge.app`, `Bridge-mac.zip`, `Bridge-mac.dmg`). Needs the Command Line Tools and bun. Xcode is not needed.

The bundled helper is built from `helper/bridge.mjs` through `patch-helper.mjs`, which only changes text when the app runs it (`BRIDGE_APP=mac`): the popup says to click Stop Always allow instead of typing a command, and shows the Bridge icon. `helper/` itself is not changed.

Downloads: `https://tmlntucjubmafblcdats.supabase.co/storage/v1/object/public/downloads/Bridge-mac.zip`
