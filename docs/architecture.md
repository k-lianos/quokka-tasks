# Architecture

Quokka Tasks is an offline Electron desktop app: tasks never leave the machine. Its one network call is the update check, which asks GitHub for the latest release (see "Updates" below). It has two processes. The Electron main process owns the window and the data file. The Angular UI runs in a sandboxed renderer and talks to the main process only through a small preload API. All business rules live in plain TypeScript that both sides share and that is unit-tested on its own.

For what the app does and why, see the design spec: `docs/superpowers/specs/2026-11-26-tasks-app-design.md`. For the UI's look, see `docs/style-guide.md`.

## Layers

```
src/domain/   business rules (pure functions, unit-tested)      ─┐
src/shared/   types and the IPC contract                        ─┤ imported by both
                                                                 │
electron/     main process + preload (Node, Electron)  ◄────────┤
src/app/      Angular UI (renderer)                    ◄────────┘
```

| Folder        | Contains                                                                                                           | May import                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| `src/domain/` | Ticket, date, view and rollover rules, data-file validation, update rules (`updates.ts`), CSV export (`export.ts`) | `src/shared/` only                  |
| `src/shared/` | `types.ts` (data model), `api.ts` (IPC channels, `window.api`), `updates.ts` (`UpdateState`)                       | nothing                             |
| `electron/`   | `main.ts`, `preload.ts`, `storage.ts`, `updates.ts`, `download.ts`                                                 | Node built-ins, Electron, the above |
| `src/app/`    | Angular components and services                                                                                    | Angular, `@angular/cdk`, the above  |

`src/domain/` and `src/shared/` import nothing from Angular, Electron, Node or the DOM. Both builds compile them: `tsconfig.electron.json` includes them next to `electron/`, and the Angular build pulls them in through `src/app/`. Keep every rule that can be a pure function here, with a `*.test.ts` beside it.

## Data model

`src/shared/types.ts` defines it. Everything is one `DataFile`, `{ version: 3, tickets: Ticket[] }`. A `Ticket` has:

- `status`: `pending`, `in_progress` or `completed`.
- `date`: a local calendar date `YYYY-MM-DD`, or `null` for the backlog.
- `position`: its 0-based index within its list (its day, or the backlog). 0 is the highest priority.
- `priority` (`high`, `normal` or `low`), `estimate` (free text) and `link` (a URL as typed): notes shown only in the focus view. `priority` doesn't affect list order. Empty `estimate`/`link` are `''`.
- `dueTime`: a time on the ticket's date, 24-hour `HH:MM` (`DUE_TIME` in `domain/validate.ts`), or `null`. It never triggers anything. A backlog ticket never has one: the domain drops it when a ticket moves to the backlog.

Two rules hold after every change:

- **Rollover** (`domain/rollover.ts`): no open ticket has a date before today. Overdue tickets move to the top of today.
- **Completed sink** (`sinkCompleted` in `domain/tickets.ts`): in every list, open tickets come first and completed ones after.

### Versioning and migrations

`tasks.json` is plain JSON on the user's disk, and it outlives every app version. A user can skip any number of releases and install the latest, so every release must read every data file any earlier release wrote, with no data loss. The `version` field is how the app tells the shapes apart.

The current version is 3 (`CURRENT_VERSION` in `domain/migrate.ts`). `parseDataFile` parses the JSON, runs `migrate` (the step chain, `STEPS` in `migrate.ts`) up to the current version, then validates the result as the current version. It also returns the version found on disk, so storage knows a migration happened. A file with a missing or unknown version, including one from a newer app, is treated as corrupt: it is kept as `tasks.corrupt-<timestamp>.json` and the app starts empty.

Shipped migrations:

- **1 → 2:** sets `priority: 'normal'`, `estimate: ''` and `link: ''` on every ticket.
- **2 → 3:** sets `dueTime: null` on every ticket.

Any change to the stored shape bumps `version` and ships a migration in the same PR. A shape change is anything an older file wouldn't satisfy or an older app would misread: a new required field, a removed or renamed field, a new allowed value, a changed meaning or format. The rules:

- **One step per version.** A migration is a pure function in `src/domain/` that turns a version-`n` file into a version-`n+1` file. On load, the app runs the steps in order from the file's version up to the current one, then validates the result as the current version. A version-1 file opened by version 5 goes 1 → 2 → 3 → 4 → 5.
- **Shipped migrations are frozen.** Once a release has shipped a version, its shape and its migration never change. Fix mistakes with a new version.
- **Migrations keep data.** Every ticket and every field value survives, moved or converted into the new shape. Pick a default for a new field that matches what the old app meant (a ticket without a new `priority` field had normal priority).
- **Back up before the first migrated save.** Before saving a file that was migrated, keep the original as `tasks.v<n>.backup.json` beside it, so a migration bug never costs the user their data. `storage.ts` does this at load. If that name exists, it uses `tasks.v<n>.backup-<timestamp>.json` instead: a backup is never overwritten. If the backup can't be written, the load fails and nothing is saved.
- **Test from a fixture.** Each migration gets a `*.test.ts` with a sample file of the old version, committed as it was written, that migrates to the expected new file. Keep a test that migrates the version-1 fixture all the way to the current version. Fixtures live in `src/domain/fixtures/`: `tasks.v<n>.json` is the old file and `tasks.v<n>.migrated.json` the expected result, both committed by hand, so a change to a step can't drift together with its test.
- **Move the current version everywhere.** Update `DataFile` in `src/shared/types.ts`, `emptyDataFile` and `parseDataFile` in `domain/validate.ts`, and the data model above.

## Main process (`electron/`)

- **`main.ts`** sets up a single-instance app with one window. The window is frameless on Linux and Windows, where the UI draws its own title bar and window buttons, and uses the native traffic lights on macOS. The window is locked down: context isolation and sandbox are on, Node integration is off, new windows are denied and navigation away from the app is blocked. The one exit is links: a `target="_blank"` link to an `http(s)` URL (`isOpenableUrl` in `domain/links.ts`) is opened in the system browser by `setWindowOpenHandler` through `openInBrowser` (`electron/links.ts`, which ignores a failed open), and the window itself is still denied. It loads `dist/renderer/browser/index.html` from `file://`. With `--dev` it loads the Angular dev server at `http://localhost:4200` instead. The data directory is always `<appData>/quokka-tasks`, unless `--user-data-dir` is passed.
- **`storage.ts`** reads and writes `tasks.json` in that directory. Writes are queued so the last save wins. Each write goes to a temp file, is fsynced and is then renamed over the real file, so a crash leaves either the old or the new file. If the file can't be parsed, it is renamed to `tasks.corrupt-<timestamp>.json` and the app starts empty with a notice. If it was migrated from an older version, `load()` first writes the original bytes to a backup (see below), then saves the migrated file, so the next launch doesn't migrate it again. If that save fails, the data still loads and the next save retries.
- **`updates.ts`** and **`download.ts`** are the update check, described in "Updates" below.
- **`preload.ts`** exposes `window.api` (the `TasksApi` from `src/shared/api.ts`) through `contextBridge`. A sandboxed preload can only `require('electron')`, so it repeats the IPC channel names. A `satisfies` check makes the compiler prove they match `src/shared/api.ts`.

### IPC

The channels are in `IPC` in `src/shared/api.ts`:

- `tasks:load` and `tasks:save` load and save the whole `DataFile`. There are no partial updates.
- `app:flush-request` and `app:flush-done` run the close handshake. When the window closes, the main process asks the UI to flush pending edits (the UI has none today: ticket edits save only on Save), waits for the UI and then for the storage queue to drain, and only then closes. A 2-second timeout bounds the whole sequence.
- `window:*` carries the minimize, maximize and close buttons and maximize-state updates for the frameless window.
- `export:csv` takes a suggested file name and the CSV text, shows the native Save dialog and writes the file. It resolves to `saved` or `cancelled` and rejects if the write fails. The main process uses only the base name of the suggested name, so the UI can't pick the folder.
- `update:state` pushes every change of the `UpdateState` to the UI, `update:get-state` returns the current one (for a UI that loads or reloads after a push), and `update:action` is the update button's click.

### Updates

`electron/updates.ts` checks `https://api.github.com/repos/k-lianos/quokka-tasks/releases/latest` 5 seconds after launch, every 6 hours, and when the machine wakes from sleep (`powerMonitor` `resume`). When `net.isOnline()` says the machine is offline it skips the check and retries every 5 minutes until online. A failed check (network error, HTTP error, rate limit, unexpected JSON) is logged with `console.warn` and changes nothing: the user sees no error. A network error (for example just after waking, before DNS is up) also retries in 5 minutes; an HTTP error or bad JSON waits for the next regular check. Only one check runs at a time.

The rules are pure and live in `src/domain/updates.ts`: `isNewer` compares versions, `pickAsset` chooses the file for this machine (the `.deb` on Linux, the `darwin-<arch>` or `win32-<arch>` zip elsewhere) and `applyCheck` gives the next `UpdateState`. A release no newer than the running version or the one already offered changes nothing (a finished download stays finished); a newer one replaces it and aborts a download in progress.

The state is `none`, `available`, `available-page` (no file fits: the button opens the release page in the system browser), `downloading`, `downloaded` or `failed`. The button (`update:action`) downloads or retries, shows the downloaded file in the file manager (`shell.showItemInFolder`), or opens the release page. `download.ts` streams the file to `<name>.part` in the Downloads folder and renames it when done, so a failed or aborted download leaves no half file. On quit (`will-quit`), `Updater.dispose()` aborts a download and removes its `.part` synchronously. It only fetches `https:` URLs and refuses an asset name that isn't a plain file name. The app doesn't install anything: the user installs the downloaded file by hand.

Checks run only in the packaged app. An unpackaged app (`npm start`, `npm run dev`) doesn't check, unless `--update-feed=<url>` is given (the e2e tests): then it checks that URL at once, may download over `http:`, and saves into `<user-data-dir>/downloads`. The packaged app ignores the switch.

## UI (`src/app/`)

Angular with standalone components, signals and no zone.js. Templates are inline in the `.ts` files. All styles are in `src/styles.css`.

### State

- **`TasksStore`** is the single source of truth for tickets. `init()` loads the file, applies rollover and the completed sink, and saves if anything moved. Every edit goes through `change(fn)`: `fn` is a pure function from `src/domain/` that returns the new ticket array. The store re-applies rollover and the completed sink, updates the signal and saves the whole file. The store also tracks `today` and checks it every minute and on window focus, so rollover still happens when the app stays open past midnight. It exposes `notice`, `saveError` and `loadError` for the banners. Nothing is saved after a load error.
- **`Board`** is shared by the shell and the pages. It holds which ticket the editor shows and handles drag-and-drop drops. Drops into a past day are refused (`domain/drop.ts`).

### Routing

The router uses hash URLs: `#/day/2026-11-26` and `#/week/2026-11-23`, where a week is identified by its Monday. Path URLs break on reload under `file://`. `index.html` has no `<base>` element: the router resolves each new hash URL against it, so `<base href="./">` dropped `index.html` from the URL and a reload showed an empty window. Guards in `app.routes.ts` send invalid dates to today and snap a week URL to its Monday. Anything else redirects to today's Day view, which is the start screen. View arithmetic (next, previous, today, switching between day and week, following today across midnight) is in `domain/views.ts`.

### Components

- **`App`** (the shell): title bar (`AppHeader` with `UpdateButton` and `WindowControls`), banners, the routed page beside the backlog list, and the ticket editor. One `cdkDropListGroup` spans the routed page and the backlog, so tickets can be dragged between any of their lists.
- **`DayPage`**: one day, as a list of `DayRow`s. On today, `NowBlock` shows the ticket to work on (`nowTicket` in `domain/day.ts`) and Up next lists the other open tickets. Other future days show a Planned list instead, and every day shows its Done list. Past days are read-only. An **Export CSV** button at the top (disabled on a day with no tickets, enabled on past days too) saves the day through `export:csv`: `dayCsv` (`domain/export.ts`) writes a `Task,Done` header and one row per ticket in on-screen order (Now, Up next or Planned, Done), with `yes` for completed and `no` otherwise, as UTF-8 with a BOM and CRLF so Excel, Google Sheets and LibreOffice open it cleanly. A failed write shows an error banner on the page. Up next hides the Now ticket, so `upNextToIndex` maps its drop indexes back to positions in the day.
- **`WeekPage`**: seven `TicketList`s, Monday to Sunday.
- **`TicketList`** and **`TicketCard`**: a list of draggable cards with completed cards locked at the bottom, plus **`AddTicket`** for creating tickets. `TicketCard`, `DayRow` and `NowBlock` show a ticket's due time (`14:00`, always 24-hour) next to its status when it has one. The backlog is a `TicketList` with date `null`.
- **`FocusView`**: the modal ticket editor. Title, description, status, date, due time, priority, estimate and link are drafts until **Save** (disabled while the title is empty), which saves and closes the modal; closing the modal or the window without saving discards them. `Board` remembers what had focus when the modal opened (the card or button clicked) and focuses it again on every close, unless that element is gone (deleted, or moved to another list by the save). The date is a native date input, a native time input for the due time, and a "No date (backlog)" checkbox (which also clears the time). Both inputs take only complete values while typing and settle when focus leaves them, because Chromium reports partial input as a change. Past days are allowed only for completed tickets (`isDateAllowed`), so a draft that breaks the rule snaps to today with a note. Save goes through `saveTicketEdits` (`domain/tickets.ts`), which moves a ticket whose date changed to the end of the new list's open tickets and enforces the same rule. The link field shows an **Open** link (`target="_blank"`) only when the draft is an `http(s)` URL; the main process opens it in the system browser. The modal also shows the created and updated dates. Delete asks first through **`ConfirmDialog`**.

## Testing

- **Unit tests (Vitest)** cover the rules: `src/domain/**/*.test.ts` and `electron/**/*.test.ts`, with `TZ` pinned to `Europe/Athens` (`vitest.config.ts`).
- **End-to-end tests (Playwright)** in `e2e/*.spec.ts` drive the built app with `_electron.launch`: main process, preload, IPC, storage and UI together. `npm run test:e2e` type-checks them (`tsconfig.e2e.json`) and runs them against the current `dist/`, so build first: the fixture refuses to launch when `dist/` is missing or older than any file in `src/` or `electron/` (unit tests and fixtures aside).
- **The fixture** (`e2e/app.ts`) gives each test a fresh temp directory passed as `--user-data-dir`, writes the test's seed as `tasks.json`, and launches with `--no-sandbox` and `--lang=en-GB` (a 24-hour time input everywhere). It exposes the window and `readData()` for what was saved. Real data is never touched; a test asserts the app's data path is the temp dir.
- **Updates** (`e2e/updates.spec.ts`) run a local fake release server per test and launch with `--update-feed` pointing at it (the fixture's `args` option), so the real Downloads folder and GitHub are never touched.
- **Export** (`e2e/export.spec.ts`) replaces `dialog.showSaveDialog` in the main process (`app.evaluate`) with a stub that answers a path in the test's temp dir or cancels, so no real dialog opens.
- **Dates** in seeds are relative to the real today (`day(n)`, `weekOf(n)`), and the tests and app share `TZ=Europe/Athens`. Past days inside a week come from the previous week, so results don't depend on the weekday. A test that crosses midnight fails with a clear message. Only the midnight-rollover test fakes the clock (`clock.install`).
- **Selectors** are roles, accessible names and labels, never CSS classes. Lists are named regions: a week column by its heading (`Mon 23`), `Backlog`, and the Day sections `Up next`, `Planned` and `Done`.
- **Saves are async**: disk checks poll (`expect.poll`). There are no retries: a flaky test is a bug to fix.
- **CI** runs them in the `e2e` job on Linux under `xvfb-run`.

## Build and packaging

- `ng build` compiles the UI into `dist/renderer/browser/`.
- `tsc -p tsconfig.electron.json` compiles `electron/`, `src/domain/` and `src/shared/` into `dist/electron/`. The entry point is `dist/electron/electron/main.js`, set as `main` in `package.json`.
- Electron Forge (`forge.config.js`) only packages the app. It ships just `package.json` and `dist/` in an asar. The makers produce a `.deb` and zips. macOS builds are signed ad hoc.
- All dependencies are devDependencies: the UI is bundled, and the main process uses only Node built-ins and Electron.
