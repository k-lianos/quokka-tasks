import type { Ticket } from '../shared/types';

/** Excel reads a CSV without a byte-order mark as the system code page and garbles non-ASCII titles. */
const BOM = '﻿';
/** CSV line ending per RFC 4180; every spreadsheet reads it. */
const EOL = '\r\n';

/** A field as RFC 4180 writes it: quoted, with inner quotes doubled, when it holds a comma, quote or line break. */
function csvField(value: string): string {
    return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * A day's tickets as CSV, in the order given: a `Task,Done` header, then the title and `yes` (completed) or `no`.
 * Starts with a BOM and uses CRLF, so Excel, Google Sheets and LibreOffice all open it cleanly.
 */
export function dayCsv(tickets: Ticket[]): string {
    const rows = [['Task', 'Done'], ...tickets.map(t => [t.title, t.status === 'completed' ? 'yes' : 'no'])];
    return BOM + rows.map(r => r.map(csvField).join(',') + EOL).join('');
}

/** The suggested file name for exporting day `date` (YYYY-MM-DD). */
export function csvFileName(date: string): string {
    return `quokka-tasks-${date}.csv`;
}
