import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { UpdateState } from '../src/shared/updates';
import { CHECK_INTERVAL_MS, createUpdater, OFFLINE_RETRY_MS, type UpdaterDeps } from './updates';

const FEED = 'https://api.example.com/releases/latest';
const ASSET_URL = 'https://dl.example.com/quokka-tasks_0.8.0_amd64.deb';
const BYTES = Buffer.from('the new release');

function release(tag: string): unknown {
    return {
        tag_name: tag,
        html_url: `https://github.com/k-lianos/quokka-tasks/releases/tag/${tag}`,
        assets: [{ name: `quokka-tasks_${tag.slice(1)}_amd64.deb`, size: BYTES.length, browser_download_url: ASSET_URL }],
    };
}

let dir: string;
let online: boolean;
let feed: () => Response | Promise<Response>;
let asset: (signal: AbortSignal | undefined) => Response | Promise<Response>;
let feedCalls: RequestInit[];
let sent: UpdateState[];
let resume: () => void;
let opened: string[];
let shown: string[];

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'quokka-updates-'));
    online = true;
    feed = () => Response.json(release('v0.8.0'));
    asset = () => new Response(BYTES);
    feedCalls = [];
    sent = [];
    resume = () => undefined;
    opened = [];
    shown = [];
});

afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
});

function updater(overrides: Partial<UpdaterDeps> = {}) {
    return createUpdater({
        feedUrl: FEED,
        currentVersion: '0.7.0',
        platform: 'linux',
        arch: 'x64',
        downloadsDir: dir,
        firstDelayMs: 5000,
        allowHttp: false,
        fetch: (async (input: string | URL | Request, init?: RequestInit) => {
            const url = String(input);
            if (url === FEED) {
                feedCalls.push(init ?? {});
                return feed();
            }
            if (url === ASSET_URL) return asset(init?.signal ?? undefined);
            throw new Error(`unexpected fetch ${url}`);
        }) as typeof globalThis.fetch,
        isOnline: () => online,
        onResume: cb => {
            resume = cb;
        },
        openExternal: url => opened.push(url),
        showItemInFolder: p => shown.push(p),
        send: s => sent.push(s),
        ...overrides,
    });
}

test('the first check waits for the start delay and sends the GitHub headers', async () => {
    const u = updater();
    u.start();
    await vi.advanceTimersByTimeAsync(4999);
    expect(feedCalls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(feedCalls).toHaveLength(1);
    expect(feedCalls[0].headers).toEqual({ Accept: 'application/vnd.github+json', 'User-Agent': 'quokka-tasks' });
    expect(sent).toEqual([{ kind: 'available', version: '0.8.0' }]);
    expect(u.state()).toEqual({ kind: 'available', version: '0.8.0' });
});

test('offline skips the check and retries every 5 minutes until online', async () => {
    online = false;
    updater().start();
    await vi.advanceTimersByTimeAsync(5000 + OFFLINE_RETRY_MS);
    expect(feedCalls).toHaveLength(0);
    online = true;
    await vi.advanceTimersByTimeAsync(OFFLINE_RETRY_MS);
    expect(feedCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(OFFLINE_RETRY_MS);
    expect(feedCalls).toHaveLength(1); // back online: no more 5-minute retries
});

test('checks again every 6 hours and on wake from sleep', async () => {
    updater().start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(feedCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS);
    expect(feedCalls).toHaveLength(2);
    resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(feedCalls).toHaveLength(3);
    expect(sent).toHaveLength(1); // the same version again changes nothing
});

test('a trigger during a check is dropped', async () => {
    let answer: (r: Response) => void = () => undefined;
    feed = () => new Promise(resolve => (answer = resolve));
    const u = updater();
    const first = u.checkNow();
    void u.checkNow();
    expect(feedCalls).toHaveLength(1);
    answer(Response.json(release('v0.8.0')));
    await first;
    expect(u.state().kind).toBe('available');
});

test('a failed check changes nothing', async () => {
    const failures: (() => Response | Promise<Response>)[] = [
        () => Promise.reject(new Error('offline')),
        () => new Response('rate limited', { status: 403 }),
        () => new Response('<html>not json</html>'),
        () => Response.json({ html_url: 'x', assets: [] }),
        () => Response.json({ tag_name: 'v0.8.0', html_url: 'x', assets: 'nope' }),
    ];
    const u = updater();
    for (const f of failures) {
        feed = f;
        await u.checkNow();
    }
    expect(sent).toEqual([]);
    expect(u.state()).toEqual({ kind: 'none' });
});

test('the button downloads, then shows the file', async () => {
    const u = updater();
    await u.checkNow();
    u.act();
    expect(u.state()).toEqual({ kind: 'downloading', version: '0.8.0', percent: null });
    await vi.waitFor(() => expect(u.state().kind).toBe('downloaded'));
    const file = path.join(dir, 'quokka-tasks_0.8.0_amd64.deb');
    expect(u.state()).toEqual({ kind: 'downloaded', version: '0.8.0', path: file });
    expect(await fs.readFile(file)).toEqual(BYTES);
    u.act();
    expect(shown).toEqual([file]);
});

test('a failed download can be retried', async () => {
    asset = () => new Response('nope', { status: 500 });
    const u = updater();
    await u.checkNow();
    u.act();
    await vi.waitFor(() => expect(u.state()).toEqual({ kind: 'failed', version: '0.8.0' }));
    asset = () => new Response(BYTES);
    u.act();
    await vi.waitFor(() => expect(u.state().kind).toBe('downloaded'));
});

test('with no file for this machine the button opens the release page', async () => {
    const u = updater({ platform: 'win32', arch: 'arm64' });
    await u.checkNow();
    expect(u.state()).toEqual({ kind: 'available-page', version: '0.8.0' });
    u.act();
    expect(opened).toEqual(['https://github.com/k-lianos/quokka-tasks/releases/tag/v0.8.0']);
});

test('a newer release during a download aborts it', async () => {
    let aborted = false;
    let requested = false;
    asset = signal => {
        requested = true;
        return new Response(
            new ReadableStream({
                start(controller) {
                    controller.enqueue(new Uint8Array([1, 2, 3]));
                    signal?.addEventListener('abort', () => {
                        aborted = true;
                        controller.error(new Error('aborted'));
                    });
                },
            }),
        );
    };
    const u = updater();
    await u.checkNow();
    u.act();
    await vi.waitFor(() => expect(requested).toBe(true));
    feed = () => Response.json(release('v0.9.0'));
    await u.checkNow();
    expect(aborted).toBe(true);
    expect(u.state()).toEqual({ kind: 'available', version: '0.9.0' });
    await vi.waitFor(async () => expect(await fs.readdir(dir)).toEqual([]));
    expect(u.state()).toEqual({ kind: 'available', version: '0.9.0' }); // the aborted download doesn't report a failure
});

test('a network failure retries in 5 minutes; an HTTP error does not', async () => {
    feed = () => Promise.reject(new Error('getaddrinfo ENOTFOUND'));
    const u = updater();
    await u.checkNow();
    feed = () => Response.json(release('v0.8.0'));
    await vi.advanceTimersByTimeAsync(OFFLINE_RETRY_MS);
    expect(feedCalls).toHaveLength(2);
    expect(u.state().kind).toBe('available');

    const v = updater();
    feed = () => new Response('rate limited', { status: 403 });
    await v.checkNow();
    await vi.advanceTimersByTimeAsync(OFFLINE_RETRY_MS);
    expect(feedCalls).toHaveLength(3);
});

test('a UI that cannot be reached does not break the download', async () => {
    const u = updater({
        send: () => {
            throw new Error('Object has been destroyed');
        },
    });
    await u.checkNow();
    u.act();
    await vi.waitFor(() => expect(u.state().kind).toBe('downloaded'));
});

test('dispose aborts a download and removes its partial file at once', async () => {
    asset = () =>
        new Response(
            new ReadableStream({
                start(controller) {
                    controller.enqueue(new Uint8Array([1, 2, 3]));
                },
            }),
        );
    const u = updater();
    await u.checkNow();
    u.act();
    await vi.waitFor(async () => expect(await fs.readdir(dir)).toEqual(['quokka-tasks_0.8.0_amd64.deb.part']));
    u.dispose();
    expect(await fs.readdir(dir)).toEqual([]);
});

test('dispose never removes anything outside the downloads folder', async () => {
    const outside = path.join(path.dirname(dir), `${path.basename(dir)}-x.deb.part`);
    await fs.writeFile(outside, 'not ours');
    try {
        feed = () =>
            Response.json({
                tag_name: 'v0.8.0',
                html_url: 'https://example.com',
                assets: [{ name: `../${path.basename(dir)}-x.deb`, size: 1, browser_download_url: ASSET_URL }],
            });
        const u = updater();
        await u.checkNow();
        u.act();
        u.dispose();
        expect(await fs.readFile(outside, 'utf8')).toBe('not ours');
    } finally {
        await fs.rm(outside, { force: true });
    }
});
