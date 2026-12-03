# Update Download Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The running app notices a newer GitHub release, shows an Update button in the title bar, and downloads the right file for this OS/CPU into the Downloads folder.

**Architecture:** Pure version/asset/state rules in `src/domain/updates.ts`; the `UpdateState` type and IPC contract in `src/shared/`; a main-process module `electron/updates.ts` that schedules checks with Electron `net`/`powerMonitor` and streams the download via `electron/download.ts`; an `UpdateButton` component in `AppHeader` fed over IPC.

**Tech Stack:** Electron 45 (`net.fetch`, `net.isOnline`, `powerMonitor`, `shell`), Angular 22 signals, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-update-download-design.md`

## Global Constraints

- No new dependencies. No change to `tasks.json`.
- Layer rules: `src/domain/` and `src/shared/` import nothing from Angular, Electron, Node or the DOM.
- Feed: `https://api.github.com/repos/k-lianos/quokka-tasks/releases/latest`, headers `Accept: application/vnd.github+json`, `User-Agent: quokka-tasks`.
- Timing: first check 5 s after start, then every 6 h, on `powerMonitor` `resume`; when `net.isOnline()` is false skip and retry every 5 min.
- Checks run only when `app.isPackaged`, or when the test switch `--update-feed=<url>` is given on an unpackaged app (then first-check delay 0, downloads go to `<userData>/downloads`).
- A failed check: `console.warn` in main, no state change, no UI.
- Labels: `Update to {v}`, `Downloading {n}%` / `Downloading…`, `Show {v} in folder`, `Download failed · Retry`.
- Template event bindings call a method returning `void`. Styles only in `src/styles.css`, tokens only.
- Conventional Commits; work on branch `feat/update-download`.

## Review Focus

- Offline at launch, then reconnect: the 5-minute retry must actually check once online (unit-test the scheduler with fake timers/injected `isOnline`, Task 4).
- GitHub returns 403 (rate limit) or HTML instead of JSON: no button, no crash (e2e "check fails" covers 500; Task 4 unit test covers non-JSON).
- Asset name with a path separator (`../x.deb`): refused, state `failed`, nothing written outside the downloads dir (Task 3 test).
- A newer release appears mid-download: old download aborted, `.part` removed, button shows the newer version (Task 2 `applyCheck` test + Task 4 abort test).
- Window reload / UI loaded after the first push: `update:get-state` returns the current state (Task 6 e2e reloads the page and still sees the button).

---

### Task 1: Pure version and asset rules

**Files:**

- Create: `src/domain/updates.ts`, `src/domain/updates.test.ts`

**Interfaces:**

- Produces:
    - `parseVersion(tag: string): [number, number, number] | null` — accepts `v1.2.3` / `1.2.3`, else `null`.
    - `isNewer(latest: string, current: string): boolean` — `false` if either doesn't parse.
    - `interface ReleaseAsset { name: string; size: number; url: string }`
    - `pickAsset(assets: ReleaseAsset[], platform: string, arch: string): ReleaseAsset | null`

- [ ] **Step 1: Write failing tests** in `updates.test.ts`:
    - `parseVersion('v0.8.0')` → `[0,8,0]`; `parseVersion('1.10.2')` → `[1,10,2]`; `null` for `''`, `'v1.2'`, `'v1.2.3-beta.1'`, `'latest'`.
    - `isNewer('v0.8.0','0.7.0')` true; `isNewer('v0.10.0','0.9.9')` true; `isNewer('v1.0.0','0.99.99')` true; `isNewer('v0.7.0','0.7.0')` false; `isNewer('v0.6.9','0.7.0')` false; `isNewer('garbage','0.7.0')` false.
    - With the v0.7.0 asset names (`quokka-tasks_0.7.0_amd64.deb`, `Quokka.Tasks-darwin-arm64-0.7.0.zip`, `Quokka.Tasks-darwin-x64-0.7.0.zip`, `Quokka.Tasks-linux-x64-0.7.0.zip`, `Quokka.Tasks-win32-x64-0.7.0.zip`): `linux/x64` → the `.deb`; `darwin/arm64` → darwin-arm64 zip; `darwin/x64` → darwin-x64 zip; `win32/x64` → win32 zip; `win32/arm64` → `null`; `freebsd/x64` → `null`.
- [ ] **Step 2:** `npm test -- src/domain/updates.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement. Linux: first asset ending `.deb`. darwin/win32: first `.zip` whose name contains `${platform}-${arch}`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Create branch `feat/update-download`, commit spec + plan + this task: `feat: version and asset rules for update checks`.

### Task 2: Update state, transitions and IPC contract

**Files:**

- Create: `src/shared/updates.ts`
- Modify: `src/shared/api.ts`, `electron/preload.ts`
- Modify: `src/domain/updates.ts`, `src/domain/updates.test.ts`

**Interfaces:**

- Produces (in `src/shared/updates.ts`): `UpdateState` exactly as in the spec (`none | available | available-page | downloading | downloaded | failed`, each non-`none` with `version: string`; `downloading.percent: number | null`; `downloaded.path: string`).
- Produces (in `src/domain/updates.ts`):
    - `interface LatestRelease { version: string; pageUrl: string; asset: ReleaseAsset | null }` (version without `v`).
    - `applyCheck(state: UpdateState, latest: LatestRelease, current: string): UpdateState` — not newer than `current` → `state` unchanged; same version as `state.version` → unchanged; otherwise `available` (asset) or `available-page` (no asset).
- Produces (in `src/shared/api.ts`): `IPC.updateState = 'update:state'`, `IPC.updateGetState = 'update:get-state'`, `IPC.updateAction = 'update:action'`; `TasksApi.updates: UpdatesApi` with `getState(): Promise<UpdateState>`, `onState(handler: (s: UpdateState) => void): () => void`, `act(): void`.

- [ ] **Step 1: Failing tests** for `applyCheck`: from `none` with newer → `available`/`available-page`; with `current` equal → `none`; `downloaded` 0.8.0 + latest 0.8.0 → same object; `downloading` 0.8.0 + latest 0.9.0 → `available` 0.9.0; `failed` 0.8.0 + latest 0.8.0 → unchanged.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `applyCheck`, the shared type, the IPC names and `updates` in `preload.ts` (mirror the `onMaximizedChange` pattern; `act` uses `ipcRenderer.send`). **Step 4:** `npm test && npm run build` → PASS (the `satisfies` check proves the channel names match).
- [ ] **Step 5:** Commit `feat: update state and IPC contract`.

### Task 3: Streaming download to a file

**Files:**

- Create: `electron/download.ts`, `electron/download.test.ts`

**Interfaces:**

- Produces: `downloadFile(opts: { url: string; dir: string; name: string; expectedSize: number; fetch: typeof globalThis.fetch; signal: AbortSignal; allowHttp: boolean; onProgress: (percent: number | null) => void }): Promise<string>` — resolves to the final path; rejects on any failure after removing `<name>.part`.

- [ ] **Step 1: Failing tests** with a `node:http` server on port 0 and Node's global `fetch`, in a `fs.mkdtemp` dir:
    - serves 100 KB → file content equals served bytes, no `.part` left, last `onProgress` value is `100`.
    - an existing `<name>` is replaced.
    - server 500 → rejects, neither `<name>` nor `<name>.part` exists.
    - `name` `'../x.deb'`, `'a/b.zip'` or `''` → rejects before fetching (server sees no request).
    - `url` `http://…` with `allowHttp: false` → rejects (https only); the other cases use `allowHttp: true` against the local server.
    - aborting the signal mid-stream → rejects and `.part` is removed.
- [ ] **Step 2:** `npm test -- electron/download.test.ts` → FAIL.
- [ ] **Step 3:** Implement: validate name (`path.basename(name) === name && name !== ''`) and the protocol is `https:` (or `http:` when `allowHttp`); fetch with `signal`; total from `Content-Length` else `expectedSize` else `null`; stream `res.body` to `<name>.part` with `stream.pipeline(Readable.fromWeb(...), counter, createWriteStream)`; throttle `onProgress` to whole-percent changes and ≥250 ms apart (always report the final 100); `fs.rename` over `<name>`; on error `fs.rm(part, { force: true })` then rethrow.
- [ ] **Step 4:** Run → PASS. **Step 5:** Commit `feat: stream update downloads to disk`.

### Task 4: Update checker in the main process

**Files:**

- Create: `electron/updates.ts`, `electron/updates.test.ts`
- Modify: `electron/main.ts` (wire into `start()`)

**Interfaces:**

- Consumes: Task 1–3 exports.
- Produces: `createUpdater(deps: UpdaterDeps): { start(): void; state(): UpdateState; act(): void; checkNow(): Promise<void> }` where
  `UpdaterDeps = { feedUrl: string; currentVersion: string; platform: string; arch: string; downloadsDir: string; firstDelayMs: number; allowHttp: boolean; fetch: typeof globalThis.fetch; isOnline: () => boolean; onResume: (cb: () => void) => void; openExternal: (url: string) => void; showItemInFolder: (path: string) => void; send: (s: UpdateState) => void }`.
  Exported constants `CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000`, `OFFLINE_RETRY_MS = 5 * 60 * 1000`, `FIRST_DELAY_MS = 5000`.

- [ ] **Step 1: Failing tests** (Vitest fake timers, a stub `fetch` returning GitHub-shaped JSON `{ tag_name, html_url, assets: [{ name, size, browser_download_url }] }`):
    - after `start()` and `firstDelayMs`, one fetch to `feedUrl` with the two headers; `send` receives `available` 0.8.0.
    - offline: no fetch at start; flip `isOnline` true and advance `OFFLINE_RETRY_MS` → one fetch.
    - advance `CHECK_INTERVAL_MS` → second fetch; `onResume` callback → another fetch.
    - a second trigger while a check is in flight → no second fetch.
    - fetch rejects / status 403 / body not JSON / missing `tag_name` → `send` not called, `state()` stays `none`.
    - `act()` in `available` → `downloading` then `downloaded` with the path (stub the download via the `fetch` dep + temp dir); `act()` in `downloaded` → `showItemInFolder(path)`; `act()` in `available-page` → `openExternal(html_url)`; download failure → `failed`, then `act()` retries.
    - newer release while `downloading` → download aborted, state `available` with the new version.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Map the GitHub JSON to `LatestRelease` (strip `v`, `browser_download_url` → `url`, `pickAsset` with `deps.platform/arch`), then `applyCheck`; send only when the state object changes. Keep one `AbortController` for the active download.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Wire into `main.ts`.** Read `--update-feed` via `app.commandLine.getSwitchValue('update-feed')`. Enabled when `app.isPackaged` (feed = GitHub URL, delay 5000, `app.getPath('downloads')`) or `!app.isPackaged && feed` (delay 0, `path.join(app.getPath('userData'), 'downloads')`, `mkdir -p`, `allowHttp: true`; packaged: `allowHttp: false`). Deps: `net.fetch`, `net.isOnline`, `powerMonitor.on('resume', …)`, `openInBrowser(url, u => shell.openExternal(u))`, `shell.showItemInFolder`, `send` → `mainWindow?.webContents.send(IPC.updateState, s)`. Register `ipcMain.handle(IPC.updateGetState, () => updater?.state() ?? { kind: 'none' })` and `ipcMain.on(IPC.updateAction, () => updater?.act())` regardless of enablement. `npm run build` → PASS.
- [ ] **Step 6:** Commit `feat: check GitHub for new releases in the main process`.

### Task 5: Update button in the title bar

**Files:**

- Create: `src/app/update-button.ts`
- Modify: `src/app/app-header.ts` (insert `<app-update-button />` before `<app-window-controls />`), `src/styles.css`

**Interfaces:**

- Consumes: `window.api.updates` (Task 2).
- Produces: `<app-update-button>` — renders nothing for `none`; otherwise one `<button type="button" class="pill-button update-button">` with the labels from Global Constraints; `disabled` while downloading; `[attr.title]` = path when downloaded; `(click)="onClick()"` → `act()`.

- [ ] **Step 1:** Implement: a signal initialised from `getState()`, updated by `onState` (unsubscribe in `DestroyRef.onDestroy`); a `computed` label. Percent shown as `Math.round`. Add `.update-button` styles with existing accent tokens (style guide).
- [ ] **Step 2:** `npm run build` → PASS (strict templates). Behaviour is proven by Task 6.
- [ ] **Step 3:** Commit `feat: update button in the title bar`.

### Task 6: End-to-end tests against a fake release server

**Files:**

- Modify: `e2e/app.ts` (fixture option `args: string[]`, default `[]`, appended to the launch args; also an optional `args` parameter on `launch`)
- Create: `e2e/updates.spec.ts`

- [ ] **Step 1: Write the tests.** A per-test `node:http` server on port 0 serving `/latest` (JSON whose `browser_download_url` points at `/asset`) and `/asset` (fixed bytes); test mode allows `http:` downloads (Task 4). Use `test.use({ args: [`--update-feed=${url}`] })` per describe (server started in `beforeAll`). Cases:
    - `99.0.0` with an asset for the current platform/arch → button `Update to 99.0.0`; click → `Show 99.0.0 in folder`; the file in `<dir>/downloads/` equals the served bytes; `page.reload()` → the button still reads `Show 99.0.0 in folder`.
    - `tag_name` = `v` + `package.json` version → wait for the server to have received the request, then the button has count 0.
    - `/latest` returns 500 → after the request, no button and no banner.
    - `/asset` returns 500 the first time, 200 after → `Download failed · Retry`; click → `Show 99.0.0 in folder`.
    - no matching asset → `Update to 99.0.0`; click opens `html_url` through stubbed `shell.openExternal` (same stub as `links.spec.ts`).
- [ ] **Step 2:** `npm run build && npm run test:e2e -- e2e/updates.spec.ts` → PASS; then the full `npm run test:e2e` → PASS.
- [ ] **Step 3:** Commit `test: e2e for update check and download`.

### Task 7: Docs and final verification

**Files:**

- Modify: `docs/architecture.md`, `README.md`

- [ ] **Step 1:** `architecture.md`: opening paragraph (no longer fully offline: one call to GitHub Releases, no task data leaves the machine); layer table rows for `domain/updates.ts`, `shared/updates.ts`, `electron/updates.ts`, `electron/download.ts`; IPC section with the three `update:*` channels; Testing section: the `--update-feed` switch (unpackaged only, delay 0, downloads into `<user-data-dir>/downloads`, allows `http:`). README: one line under the intro that the app checks GitHub for new releases and can download them.
- [ ] **Step 2:** `npm run format:check && npm test && npm run build && npm run test:e2e` → all PASS.
- [ ] **Step 3:** Commit `docs: update checks in architecture and README`.
- [ ] **Step 4 (manual, can't be automated):** `npm start` with `--update-feed` against a local server to eyeball the button in the header (look and fit on Linux; macOS when available). After the next real release, the packaged `.deb` shows the button and downloads from GitHub.
