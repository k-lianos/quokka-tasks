// The update check against a fake GitHub release server. --update-feed points the (unpackaged) app at
// it: it checks at once and saves downloads into <user-data-dir>/downloads, never the real Downloads folder.
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test as base } from './app';

const { version } = require('../package.json') as { version: string };

const BYTES = Buffer.from('a fake quokka release');
const PAGE_URL = 'https://github.com/k-lianos/quokka-tasks/releases/tag/v99.0.0';
/** Every file a real release has, so the app finds one for whatever machine runs the tests. */
const NAMES = [
    'quokka-tasks_99.0.0_amd64.deb',
    'Quokka.Tasks-darwin-arm64-99.0.0.zip',
    'Quokka.Tasks-darwin-x64-99.0.0.zip',
    'Quokka.Tasks-linux-x64-99.0.0.zip',
    'Quokka.Tasks-win32-x64-99.0.0.zip',
];

/** How the fake server answers the release check (decided before the app launches, since it checks at once). */
type LatestReply = 'newer' | 'same' | 'error' | 'no-file';

interface Feed {
    /** Paths requested so far. */
    requests: string[];
    /** The HTTP status for GET /asset (200 serves BYTES). Can change during a test. */
    assetStatus: number;
}

const test = base.extend<{ latestReply: LatestReply; feed: Feed & { url: string } }>({
    latestReply: ['newer', { option: true }],
    feed: async ({ latestReply }, use) => {
        const feed = { requests: [] as string[], assetStatus: 200, url: '' };
        const server = http.createServer((req, res) => {
            feed.requests.push(req.url ?? '');
            if (req.url === '/latest') {
                if (latestReply === 'error') return void res.writeHead(500).end();
                const tag = latestReply === 'same' ? `v${version}` : 'v99.0.0';
                const names = latestReply === 'no-file' ? [] : NAMES;
                const assets = names.map(name => ({ name, size: BYTES.length, browser_download_url: `${base}/asset` }));
                res.writeHead(200, { 'Content-Type': 'application/json' }).end(
                    JSON.stringify({ tag_name: tag, html_url: PAGE_URL, assets }),
                );
            } else if (req.url === '/asset' && feed.assetStatus === 200) {
                res.writeHead(200, { 'Content-Length': BYTES.length }).end(BYTES);
            } else {
                res.writeHead(req.url === '/asset' ? feed.assetStatus : 404).end();
            }
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        feed.url = `${base}/latest`;
        await use(feed);
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    },
    args: async ({ feed }, use) => {
        await use([`--update-feed=${feed.url}`]);
    },
});

/** The title bar's update button, whatever its current label. */
const updateButton = (page: Page) => page.getByRole('button', { name: /^(Update to |Downloading|Show .* in folder|Download failed)/ });

test('a newer release downloads into the downloads folder', async ({ quokka: { page, dir } }) => {
    await expect(updateButton(page)).toHaveText('Update to 99.0.0');
    await updateButton(page).click();
    await expect(updateButton(page)).toHaveText('Show 99.0.0 in folder');
    const downloads = path.join(dir, 'downloads');
    const [file] = await fs.readdir(downloads);
    expect(NAMES).toContain(file);
    expect(await fs.readFile(path.join(downloads, file))).toEqual(BYTES);
    await expect(updateButton(page)).toHaveAttribute('title', path.join(downloads, file));

    // A reloaded UI asks the main process for the state it missed.
    await page.reload();
    await expect(updateButton(page)).toHaveText('Show 99.0.0 in folder');
});

test('a failed download can be retried', async ({ quokka: { page }, feed }) => {
    feed.assetStatus = 500;
    await updateButton(page).click();
    await expect(updateButton(page)).toHaveText('Download failed · Retry');
    feed.assetStatus = 200;
    await updateButton(page).click();
    await expect(updateButton(page)).toHaveText('Show 99.0.0 in folder');
});

test.describe('with no file for this machine', () => {
    test.use({ latestReply: 'no-file' });

    test('the button opens the release page in the browser', async ({ quokka: { app, page } }) => {
        await app.evaluate(({ shell }) => {
            const opened: string[] = [];
            (globalThis as { opened?: string[] }).opened = opened;
            shell.openExternal = async (url: string) => {
                opened.push(url);
            };
        });
        await expect(updateButton(page)).toHaveText('Update to 99.0.0');
        await updateButton(page).click();
        await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened)).toEqual([PAGE_URL]);
    });
});

for (const [reply, what] of [
    ['same', 'the running version'],
    ['error', 'a failed check'],
] as const) {
    test.describe(`with ${what}`, () => {
        test.use({ latestReply: reply });

        test('shows no update button', async ({ quokka: { page }, feed }) => {
            await expect.poll(() => feed.requests).toContain('/latest');
            // The answer has arrived; give the main process a moment to (not) push a state.
            await page.waitForTimeout(300);
            await expect(updateButton(page)).toHaveCount(0);
        });
    });
}
