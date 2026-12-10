# Export a day to CSV

## Intent

On the Day view, one button saves that day's tasks as a CSV file. The user shares the file as a simple report of what got done and what didn't. It must open cleanly in Excel, Google Sheets and LibreOffice.

## Goals

- An **Export CSV** button on the Day view, for any day (past, today, future).
- The file name defaults to `quokka-tasks-YYYY-MM-DD.csv`, where the date is the day being viewed.
- The file has two columns, task title and done.

## Non-goals

- No export from the Week view or the backlog.
- No other fields (status detail, due time, priority, estimate, link, description).
- No other formats and no export settings.

## Anti-goals

- A file that opens garbled in Excel: broken accented or Greek characters, or titles split across columns.
- Any change to `tasks.json`.

## File format

- Header row `Task,Done`, then one row per task on that day, in the order the Day view shows them (open first, then done).
- `Done` is `yes` for a completed task and `no` for any other status (pending and in progress).
- Comma-separated, CRLF line endings, UTF-8 with a BOM, so Excel detects the encoding.
- A field containing a comma, a double quote, CR or LF is wrapped in double quotes, with inner quotes doubled (RFC 4180).
- Formula injection is my call. A title starting with `=`, `+`, `-` or `@` would run as a formula in a spreadsheet. Titles here are the user's own, so I'm leaving them as typed.

## Approaches

- **A. Native "Save as…" dialog with the name pre-filled. Picked.** The user chooses the folder, since the file is shared. Cancelling does nothing, and overwriting gets the dialog's usual confirmation.
- **B. Save straight to Downloads and show the file in the file manager.** One click, but exporting twice either overwrites or produces `(1)` names, and the user goes looking for the file anyway.
- **C. Download from the renderer (Blob + `<a download>`). Dropped.** It ends up in the same dialog with less control, and it's harder to test.

## The how, as decided

- **Domain:** a pure function in `src/domain/` (e.g. `export.ts`) turns a day's tickets into the CSV text and builds the file name. It gets unit tests for quoting, the BOM, CRLF and yes/no.
- **IPC:** a new channel (e.g. `export:csv`) in `src/shared/api.ts` and the preload. The renderer sends the default file name and the CSV text. The main process shows `dialog.showSaveDialog` (parent window, default name, CSV filter) and writes the file. It resolves to saved or cancelled, and rejects on a write error.
- **UI:** a quiet `.button` with an inline SVG download icon and the label "Export CSV", at the top right of the day page above the sections. It is disabled when the day has no tasks. A write error shows in the existing banner style.
- **Tests:** unit tests for the domain function. An e2e test stubs `dialog.showSaveDialog` in the main process (via `electronApp.evaluate`) to return a path in the test's temp dir, clicks the button, and checks the file's contents. A second e2e test covers the disabled state on an empty day.
- **Docs:** update `docs/architecture.md` (IPC list, components, domain table).

## Left to the builder

- Exact names of the function, the channel and the CSS class.
- How the save-error message is worded and shown, within the existing banner pattern.
