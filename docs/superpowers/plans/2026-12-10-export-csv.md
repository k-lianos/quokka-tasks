# Export a Day to CSV Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An "Export CSV" button on the Day view saves that day's tasks (title + done yes/no) through a native Save dialog as `quokka-tasks-YYYY-MM-DD.csv`.

**Architecture:** A pure domain function builds the CSV text and the file name. The renderer sends both over a new IPC channel. The main process shows `dialog.showSaveDialog` and writes the file. `DayPage` owns the button and a local error banner.

**Tech Stack:** TypeScript, Angular (signals, standalone, inline templates), Electron (`dialog`, `node:fs/promises`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-export-csv-design.md`

## Global Constraints

- No change to `tasks.json` / `DataFile`; no version bump.
- No new dependencies.
- `src/domain/` and `src/shared/` import nothing from Angular, Electron, Node or the DOM.
- All styles in `src/styles.css`, design tokens only, no raw colours. Icons are inline SVG, `class="icon"`, `aria-hidden="true"`.
- Template event bindings call a method that returns `void`.
- CSV: header `Task,Done`; `yes` for `completed`, `no` otherwise; `,` separator; CRLF line endings (including after the last row); UTF-8 BOM `﻿` at the start; RFC 4180 quoting for fields containing `,` `"` CR or LF (inner `"` doubled). Titles are written as typed (no formula-injection guard).
- File name: `quokka-tasks-YYYY-MM-DD.csv`, the date of the day being viewed.
- Button label "Export CSV"; disabled when the day has no tasks; enabled on past, today and future days.

## Review Focus

1. **Title with comma, quote or newline**: stays one cell in a spreadsheet. Pinned by unit test `quotes fields with commas, quotes and line breaks` (Task 1).
2. **Non-ASCII titles (Greek, accents)**: file starts with the BOM and the bytes are UTF-8. Pinned by unit test `starts with a BOM` (Task 1) and the e2e test reading the file as UTF-8 with a Greek title (Task 2).
3. **On today, the Now ticket is an in-progress ticket that isn't at position 0**: rows follow the screen order (Now, Up next, Done), not raw positions. Pinned by e2e `exports today in on-screen order` (Task 2).
4. **User cancels the Save dialog**: no file is written, no error is shown. Pinned by e2e `cancelling the dialog writes nothing` (Task 2).
5. **Write fails (folder gone, no permission)**: an error banner appears and the app keeps working. Pinned by e2e `a failed write shows an error` (Task 2).

---

### Task 1: CSV builder in the domain

**Files:**

- Create: `src/domain/export.ts`
- Test: `src/domain/export.test.ts`

**Interfaces:**

- Produces: `dayCsv(tickets: Ticket[]): string` — tickets in the order they should appear; returns the full file text including BOM. `csvFileName(date: string): string` — `quokka-tasks-${date}.csv`.

- [ ] **Step 1: Write the failing tests** in `src/domain/export.test.ts` (use `makeTicket` from `./testUtils`):

```ts
const BOM = '﻿';

test('writes a header and yes/no per ticket, in the given order', () => {
    const t = [
        makeTicket({ id: 'a', title: 'Alpha', status: 'in_progress' }),
        makeTicket({ id: 'b', title: 'Bravo', status: 'pending' }),
        makeTicket({ id: 'c', title: 'Charlie', status: 'completed' }),
    ];
    expect(dayCsv(t)).toBe(`${BOM}Task,Done\r\nAlpha,no\r\nBravo,no\r\nCharlie,yes\r\n`);
});

test('starts with a BOM and keeps non-ASCII titles as is', () => {
    expect(dayCsv([makeTicket({ id: 'a', title: 'Καφές café' })])).toBe(`${BOM}Task,Done\r\nΚαφές café,no\r\n`);
});

test('quotes fields with commas, quotes and line breaks', () => {
    const t = [
        makeTicket({ id: 'a', title: 'Milk, eggs' }),
        makeTicket({ id: 'b', title: 'Say "hi"' }),
        makeTicket({ id: 'c', title: 'Line\nbreak' }),
        makeTicket({ id: 'd', title: 'CR\rhere' }),
    ];
    expect(dayCsv(t)).toBe(`${BOM}Task,Done\r\n"Milk, eggs",no\r\n"Say ""hi""",no\r\n"Line\nbreak",no\r\n"CR\rhere",no\r\n`);
});

test('an empty day is just the header', () => {
    expect(dayCsv([])).toBe(`${BOM}Task,Done\r\n`);
});

test('csvFileName uses the day', () => {
    expect(csvFileName('2026-12-10')).toBe('quokka-tasks-2026-12-10.csv');
});
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run src/domain/export.test.ts`
Expected: FAIL, cannot resolve `./export`.

- [ ] **Step 3: Implement `dayCsv` and `csvFileName` in `src/domain/export.ts`**, with a private `csvField(value: string): string` doing the RFC 4180 quoting. Doc comment on `dayCsv` says why the BOM and CRLF are there (Excel).

- [ ] **Step 4: Run and see them pass**

Run: `npx vitest run src/domain/export.test.ts`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add src/domain/export.ts src/domain/export.test.ts
git commit -m "feat: build a day's tasks as CSV"
```

---

### Task 2: Save dialog, Export button, e2e tests, docs

**Files:**

- Modify: `src/shared/api.ts` (new channel + `TasksApi` method)
- Modify: `electron/preload.ts` (repeat channel, expose method)
- Modify: `electron/main.ts` (handler in `start()`)
- Modify: `src/app/day-page.ts` (button, export method, error banner)
- Modify: `src/styles.css` (toolbar row)
- Create: `e2e/export.spec.ts`
- Modify: `docs/architecture.md` (domain table, IPC list, `DayPage` component, Testing note)

**Interfaces:**

- Consumes: `dayCsv`, `csvFileName` from Task 1.
- Produces: `IPC.exportCsv = 'export:csv'`; `TasksApi.exportCsv(fileName: string, content: string): Promise<'saved' | 'cancelled'>` (rejects if the file could not be written).

- [ ] **Step 1: Write the failing e2e tests** in `e2e/export.spec.ts`. Use the fixture (`test`, `expect`, `dataFile`, `day`, `ticket`, `goTo`) from `./app`. A helper stubs the dialog in the main process; it must be called after launch and stub by property assignment, so `main.ts` must call `dialog.showSaveDialog` (not a destructured copy):

```ts
async function stubSaveDialog(app: ElectronApplication, filePath: string | null): Promise<void> {
    await app.evaluate(({ dialog }, p) => {
        dialog.showSaveDialog = (async (..._args: unknown[]) =>
            p === null ? { canceled: true, filePath: '' } : { canceled: false, filePath: p }) as typeof dialog.showSaveDialog;
    }, filePath);
}
```

Also record the default name the app asked for: have the stub store `args.at(-1).defaultPath` on `globalThis` and read it back with `app.evaluate`.

Tests (seed via `test.use`):

- `exports today in on-screen order`: seed today with `Alpha` (pending, position 0), `Καφές, "now"` (in_progress, position 1, so it's Now), `Done one` (completed, position 2). Stub to `path.join(dir, 'out.csv')`, click `getByRole('button', { name: 'Export CSV' })`. `expect.poll` the file read as `utf8` to equal `'﻿Task,Done\r\n"Καφές, ""now""",no\r\nAlpha,no\r\nDone one,yes\r\n'`. The recorded default path ends with `quokka-tasks-${day(0)}.csv`.
- `exports a past day`: seed `day(-1)` with one completed ticket; `goTo(page, '#/day/' + day(-1))`; button is enabled; export writes `…Task,Done\r\n<title>,yes\r\n`; default name uses `day(-1)`.
- `the button is disabled on an empty day`: no seed; `expect(button).toBeDisabled()`.
- `cancelling the dialog writes nothing`: stub `null`, click, then assert no `out.csv` in `dir` and no `alert` role visible.
- `a failed write shows an error`: stub to `path.join(dir, 'missing', 'out.csv')`; click; `expect(page.getByRole('alert')).toContainText("Couldn't export")`.

- [ ] **Step 2: Build and run, see them fail**

Run: `npm run build && npx playwright test e2e/export.spec.ts`
Expected: FAIL, no button named "Export CSV".

- [ ] **Step 3: Add the channel and API.** In `src/shared/api.ts` add `exportCsv: 'export:csv'` to `IPC` and to `TasksApi`:

```ts
/** Asks where to save `content` (a Save dialog pre-filled with `fileName`) and writes it. Rejects if the file could not be written. */
exportCsv(fileName: string, content: string): Promise<'saved' | 'cancelled'>;
```

Repeat the channel in `electron/preload.ts` and expose `exportCsv: (fileName, content) => ipcRenderer.invoke(IPC.exportCsv, fileName, content)`.

- [ ] **Step 4: Handle it in `electron/main.ts`** inside `start()`: `ipcMain.handle(IPC.exportCsv, async (e, fileName: string, content: string) => …)`. Show `dialog.showSaveDialog(win, { defaultPath: path.basename(fileName), filters: [{ name: 'CSV', extensions: ['csv'] }] })` with `win = senderWindow(e)` (call the no-window overload if null). Return `'cancelled'` when `canceled` or no `filePath`. Otherwise `await fs.writeFile(filePath, content, 'utf8')` (from `node:fs/promises`) and return `'saved'`. Let the write error reject. `path.basename` keeps a renderer-supplied name from steering the folder.

- [ ] **Step 5: Add the button to `DayPage`.** At the top of `.day-page`, before the Now block, a `<div class="day-toolbar">` with:

```html
<button type="button" class="button button-with-icon" [disabled]="!tickets().length" (click)="exportCsv()">
    <svg class="icon" …download arrow… aria-hidden="true" />
    Export CSV
</button>
```

and below it, when `exportError()` is set, `<div class="banner banner-error" role="alert">Couldn't export: the file was not saved</div>`.

In the class: `protected readonly exportError = signal(false)` and `protected exportCsv(): void`, which clears the error and calls `window.api.exportCsv(csvFileName(this.date()), dayCsv(rows))`. Here `rows = [...(this.now() ? [this.now()!] : []), ...this.upNext(), ...this.done()]`, the on-screen order. On rejection it sets the error, and on `'saved'`/`'cancelled'` it does nothing. Use `void` on the promise chain so the method returns `void`. Clear the error when the date changes too, using an `effect` on `date()`.

- [ ] **Step 6: Style it** in `src/styles.css` next to the Day page rules. `.day-toolbar` is `display: flex; justify-content: flex-end;`. `.button-with-icon` is `display: inline-flex; align-items: center; gap: var(--space-2);`. Use tokens only.

- [ ] **Step 7: Build and run the e2e tests, see them pass**

Run: `npm run build && npx playwright test e2e/export.spec.ts`
Expected: 5 passed.

- [ ] **Step 8: Update `docs/architecture.md`:**
- Add `export.ts` (CSV export) to the `src/domain/` row of the layers table.
- Add an IPC bullet: `export:csv` shows the Save dialog and writes the file. The main process takes only the base name of the suggested file name.
- Add the Export CSV button and its error banner to the `DayPage` description.
- In Testing, note that export tests stub `dialog.showSaveDialog` in the main process.

- [ ] **Step 9: Full verification**

Run: `npm run format && npm test && npm run build && npm run test:e2e`
Expected: all unit and e2e tests pass, and the build succeeds.

- [ ] **Step 10: Commit**

```bash
git add src/shared/api.ts electron/preload.ts electron/main.ts src/app/day-page.ts src/styles.css e2e/export.spec.ts docs/architecture.md
git commit -m "feat: export a day's tasks to CSV from the Day view"
```

---

## Manual check (can't be judged by a test)

- The button's look and position on the Day page, and that the real Save dialog opens with the name pre-filled (the e2e tests stub the dialog). Open one exported file in LibreOffice to confirm it opens as two clean columns.
