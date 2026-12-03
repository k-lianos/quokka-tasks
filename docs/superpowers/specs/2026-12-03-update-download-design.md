# Update download: design

## Intent

Releases are published with `/release` as GitHub Releases (a `.deb` plus `linux-x64`,
`darwin-arm64`, `darwin-x64` and `win32-x64` zips). Today a running copy of Quokka Tasks never
learns that a newer version exists. This feature makes the app notice a new release, show an
**Update** button in the title bar, and on click download the right file for this machine into the
user's Downloads folder, ready to install by hand.

The app stops being fully offline: it now makes one kind of network call, to the GitHub Releases
API. Nothing about the user's tasks ever leaves the machine.

## Goals

- Detect a newer published release while the app is running, without the user doing anything.
- One click downloads the file that fits this OS and CPU, with visible progress.
- When it's done, one click shows the file in the system file manager.
- No internet, GitHub down or rate-limited: nothing visible happens, and checks resume later.

## Non-goals

- Installing the update or restarting the app (auto-update). Electron's built-in updater needs a
  signed macOS app and a Squirrel installer on Windows, and doesn't support Linux; replacing an
  unsigned app in place per platform was judged too much work. The user installs the downloaded
  file as in `docs/releasing.md` step 4 / the README.
- Release notes in the app, "skip this version", or a setting to turn checks off.
- Checksum or signature verification of the download (GitHub Releases over HTTPS is trusted).

## Anti-goals

- Any error UI for a failed **check**. A user offline on a train must see nothing.
- Slowing startup: the first check waits until the app has been up a few seconds.
- Network access from the renderer. The UI's CSP and sandbox stay as they are.

## Approaches considered

1. **Main process checks and downloads (chosen).** A new `electron/updates.ts` calls the GitHub API
   with `net.fetch`, picks the asset, streams it to disk and pushes status to the UI over IPC. All
   network code is in one locked-down place, and the main process can choose where the file goes.
2. **Button opens the release page in the browser.** Much less code (reuses `openInBrowser`), but
   the user downloads by hand. Kept only as the fallback when no asset fits (see below).
3. **Renderer fetches from GitHub.** Rejected: needs the CSP loosened for no benefit.

## Design

### When to check

- 5 seconds after launch.
- Every 6 hours while the app runs (4 calls a day, well under GitHub's 60 unauthenticated
  requests per hour per IP). Releases come in bursts, so a few hours' lag is fine.
- On `powerMonitor` `resume` (wake from sleep).
- Before every check, `net.isOnline()`. If offline, skip the check and retry every 5 minutes until
  online, so reconnecting is picked up without the renderer's help. _(Builder's call made in the
  design: the main process has no "online" event, and polling `isOnline` is local and free.)_
- Only one check runs at a time; a trigger during a check is dropped.
- Checks are off when the app is not packaged (`npm start`, `npm run dev`), except when the test
  switch below is given.

### The check

`GET https://api.github.com/repos/k-lianos/quokka-tasks/releases/latest` (excludes drafts and
pre-releases), with `Accept: application/vnd.github+json` and a generic `User-Agent:
quokka-tasks`. Any failure (network, non-200, bad JSON, missing fields) is logged with
`console.warn` in the main process and otherwise ignored.

From the response: `tag_name` (e.g. `v0.8.0`), `html_url`, and `assets[]` (`name`, `size`,
`browser_download_url`). The update is available when the tag's version is newer than
`app.getVersion()`.

### Pure rules (`src/domain/updates.ts`, unit-tested)

- `parseVersion(tag)`: `v1.2.3` or `1.2.3` → `[1, 2, 3]`, anything else → `null` (no pre-release
  tags are published).
- `isNewer(latest, current)`: numeric comparison by major, minor, patch.
- `pickAsset(assets, platform, arch)`:
    - `linux` → the `.deb` (the documented install). _(Builder's call: the app can't tell how it was
      installed; the `.deb` is what the README and `releasing.md` install.)_
    - `darwin` → the zip whose name contains `darwin-${arch}` (`arm64` or `x64`).
    - `win32` → the zip whose name contains `win32-${arch}`.
    - No match (e.g. Windows on ARM) → `null`.

These live in `src/domain/` so they follow the layer rules: plain TypeScript, no Electron or Node.

### Update state (`src/shared/`)

```ts
type UpdateState =
    | { kind: 'none' }
    | { kind: 'available'; version: string } // has a matching asset
    | { kind: 'available-page'; version: string } // no matching asset: open the release page
    | { kind: 'downloading'; version: string; percent: number | null } // null when size unknown
    | { kind: 'downloaded'; version: string; path: string }
    | { kind: 'failed'; version: string }; // the download failed; click retries
```

The main process owns the state. Rules:

- A check that finds a newer version than the one in the state replaces it (even mid-download of
  an older one: that download is aborted and its partial file removed).
- A check that finds the same version leaves the state alone (no reset of `downloaded`).
- A failed check never changes the state.

### IPC

Added to `IPC` in `src/shared/api.ts` and repeated in `preload.ts` as usual:

- `update:state` (main → UI, push) whenever the state changes.
- `update:get-state` (invoke) so a UI that loads after the first push gets the current state.
- `update:action` (send) — the button click. The main process decides what it means from the
  current state: `available`/`failed` → download, `available-page` → open `html_url` in the system
  browser via `openInBrowser`, `downloaded` → `shell.showItemInFolder(path)`.

`window.api.updates` exposes `getState()`, `onState(handler)` (returns unsubscribe) and `act()`.

### Download

- Destination: `app.getPath('downloads')`, file name = `path.basename(asset.name)`; refuse an asset
  name that differs from its basename or is empty.
- `net.fetch(browser_download_url)` (follows GitHub's redirect), stream to `<name>.part`, then
  rename over `<name>` (an existing file with that name is replaced: it is the same release file).
  Only `https:` URLs are fetched.
- Progress from `Content-Length` (falling back to the asset's `size`), sent at most every 250 ms
  and on whole-percent changes.
- Any error → delete the `.part`, state `failed`.

### UI

A button in `AppHeader`, just before `app-window-controls`, shown for every state except `none`.
A small `UpdateButton` component reads a signal fed by `window.api.updates`.

| State            | Label                               | Click              |
| ---------------- | ----------------------------------- | ------------------ |
| `available`      | Update to 0.8.0                     | download           |
| `available-page` | Update to 0.8.0                     | opens release page |
| `downloading`    | Downloading 42% (or "Downloading…") | disabled           |
| `downloaded`     | Show 0.8.0 in folder                | shows file         |
| `failed`         | Download failed · Retry             | download again     |

Styled with existing tokens in `src/styles.css` (style guide). On macOS it sits at the right of the
header as well. The `title` attribute on the downloaded state shows the full path.

### Testing

- **Unit (Vitest):** `parseVersion`, `isNewer`, `pickAsset` per platform/arch, including no match.
- **E2E (Playwright):** a test switch `--update-feed=<url>`, honoured only when the app is not
  packaged, replaces the GitHub API URL, enables checks, shortens the first-check delay to 0, and
  sends downloads to `<user-data-dir>/downloads` so the real Downloads folder is never touched.
  The fixture gains an option to pass it. Each test starts a local `node:http` server serving a
  fake `releases/latest` JSON and a small asset file. Cases:
    - newer version → button "Update to 99.0.0"; click → file appears in the downloads dir with the
      served bytes, button becomes "Show 99.0.0 in folder" (the click on that is not asserted: it
      opens a file manager).
    - same version as `package.json` → no button.
    - server returns 500 / is unreachable → no button, no banner.
    - asset download returns 500 → "Download failed · Retry"; retry against a fixed server succeeds.
- **Manual:** how the button looks in the header on Linux and macOS (a test can't judge looks);
  one real run of the packaged `.deb` against GitHub after the next release.

### Docs

- `docs/architecture.md`: the app is no longer fully offline; `electron/updates.ts`, the new IPC
  channels, `domain/updates.ts`, the `--update-feed` test switch.
- README: one line that the app checks GitHub for new releases.
- `package.json` description "Personal offline weekly tasks app" can stay ("offline" still holds
  for the data).

### Constraints

- No new dependencies (Electron's `net` and `powerMonitor`, Node's `fs` and `http` only).
- No change to `tasks.json`, so no migration.
- Layer rules: version/asset logic in `src/domain/`, state type and IPC in `src/shared/`, network
  and file system in `electron/`.

## Left to the builder

- Exact timer plumbing and how the module is wired into `start()` in `main.ts`.
- The button's exact styling within the style guide.
- How the e2e fixture exposes the fake server and the extra launch switch.
