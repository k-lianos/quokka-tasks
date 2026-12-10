import type { ElectronApplication, Page } from '@playwright/test';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { dataFile, day, expect, goTo, test, ticket } from './app';

const BOM = '﻿';

/**
 * Replace the native Save dialog in the main process: it answers `filePath`, or cancels when null.
 * Each call's suggested path is recorded, so tests can read it back with `askedFor`.
 */
async function stubSaveDialog(app: ElectronApplication, filePath: string | null): Promise<void> {
    await app.evaluate(({ dialog }, p) => {
        const g = globalThis as unknown as { asked: string[] };
        g.asked = [];
        dialog.showSaveDialog = (async (...args: unknown[]) => {
            g.asked.push((args.at(-1) as { defaultPath?: string }).defaultPath ?? '');
            return p === null ? { canceled: true, filePath: '' } : { canceled: false, filePath: p };
        }) as typeof dialog.showSaveDialog;
    }, filePath);
}

/** The suggested paths the app passed to the Save dialog so far. */
function askedFor(app: ElectronApplication): Promise<string[]> {
    return app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
}

const exportButton = (page: Page) => page.getByRole('button', { name: 'Export CSV' });

async function readIfThere(file: string): Promise<string | null> {
    try {
        return await fs.readFile(file, 'utf8');
    } catch {
        return null;
    }
}

test.describe('today', () => {
    test.use({
        seed: dataFile([
            ticket({ id: 'a', title: 'Alpha', date: day(0), position: 0 }),
            ticket({ id: 'b', title: 'Καφές, "now"', date: day(0), position: 1, status: 'in_progress' }),
            ticket({ id: 'c', title: 'Done one', date: day(0), position: 2, status: 'completed' }),
        ]),
    });

    test('exports today in on-screen order', async ({ quokka: { app, page, dir } }) => {
        const out = path.join(dir, 'out.csv');
        await stubSaveDialog(app, out);
        await exportButton(page).click();
        await expect.poll(() => readIfThere(out)).toBe(`${BOM}Task,Done\r\n"Καφές, ""now""",no\r\nAlpha,no\r\nDone one,yes\r\n`);
        expect(await askedFor(app)).toEqual([`quokka-tasks-${day(0)}.csv`]);
    });

    test('cancelling the dialog writes nothing', async ({ quokka: { app, page, dir } }) => {
        await stubSaveDialog(app, null);
        await exportButton(page).click();
        await expect.poll(() => askedFor(app)).toHaveLength(1);
        expect(await fs.readdir(dir)).not.toContain('out.csv');
        await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('a failed write shows an error', async ({ quokka: { app, page, dir } }) => {
        await stubSaveDialog(app, path.join(dir, 'missing', 'out.csv'));
        await exportButton(page).click();
        await expect(page.getByRole('alert')).toContainText("Couldn't export");
    });
});

test.describe('a past day', () => {
    test.use({ seed: dataFile([ticket({ id: 'a', title: 'Shipped', date: day(-1), position: 0, status: 'completed' })]) });

    test('exports a past day', async ({ quokka: { app, page, dir } }) => {
        const out = path.join(dir, 'out.csv');
        await goTo(page, `#/day/${day(-1)}`);
        await stubSaveDialog(app, out);
        await expect(exportButton(page)).toBeEnabled();
        await exportButton(page).click();
        await expect.poll(() => readIfThere(out)).toBe(`${BOM}Task,Done\r\nShipped,yes\r\n`);
        expect(await askedFor(app)).toEqual([`quokka-tasks-${day(-1)}.csv`]);
    });
});

test('the button is disabled on an empty day', async ({ quokka: { page } }) => {
    await expect(exportButton(page)).toBeDisabled();
});
