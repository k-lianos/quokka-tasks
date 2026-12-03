// Checks GitHub for a newer release and downloads it on request. The only network access in the app.
// Electron is passed in (UpdaterDeps), so this module is unit-tested with a stub fetch and fake timers.
import * as fs from 'node:fs/promises';
import { applyCheck, pickAsset, type LatestRelease, type ReleaseAsset } from '../src/domain/updates';
import type { UpdateState } from '../src/shared/updates';
import { downloadFile } from './download';

export const GITHUB_FEED_URL = 'https://api.github.com/repos/k-lianos/quokka-tasks/releases/latest';
export const FIRST_DELAY_MS = 5000;
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const OFFLINE_RETRY_MS = 5 * 60 * 1000;

export interface UpdaterDeps {
    feedUrl: string;
    /** The running version, from package.json. */
    currentVersion: string;
    /** As Node's process.platform and process.arch. */
    platform: string;
    arch: string;
    downloadsDir: string;
    firstDelayMs: number;
    /** Only the e2e test server needs http. */
    allowHttp: boolean;
    fetch: typeof globalThis.fetch;
    isOnline: () => boolean;
    /** Registers a callback for waking from sleep. */
    onResume: (cb: () => void) => void;
    openExternal: (url: string) => void;
    showItemInFolder: (path: string) => void;
    /** Pushes a changed state to the UI. */
    send: (state: UpdateState) => void;
}

export interface Updater {
    /** Schedules the checks: after the start delay, every 6 hours and on wake from sleep. */
    start(): void;
    state(): UpdateState;
    /** The update button: download (or retry), show the downloaded file, or open the release page. */
    act(): void;
    /** One check now. Offline or already checking: does nothing (offline also schedules a retry). */
    checkNow(): Promise<void>;
}

export function createUpdater(deps: UpdaterDeps): Updater {
    let state: UpdateState = { kind: 'none' };
    /** The release behind the current state (for its file and page). */
    let release: LatestRelease | null = null;
    let checking = false;
    let offlineRetry: ReturnType<typeof setTimeout> | null = null;
    let download: AbortController | null = null;

    function set(next: UpdateState): void {
        if (next === state) return;
        state = next;
        deps.send(next);
    }

    async function checkNow(): Promise<void> {
        if (checking) return;
        if (!deps.isOnline()) {
            offlineRetry ??= setTimeout(() => {
                offlineRetry = null;
                void checkNow();
            }, OFFLINE_RETRY_MS);
            return;
        }
        checking = true;
        try {
            const latest = await fetchLatest();
            const next = applyCheck(state, latest, deps.currentVersion);
            if (next !== state) {
                download?.abort();
                download = null;
                release = latest;
                set(next);
            }
        } catch (e) {
            console.warn('Update check failed:', e instanceof Error ? e.message : e);
        } finally {
            checking = false;
        }
    }

    async function fetchLatest(): Promise<LatestRelease> {
        const res = await deps.fetch(deps.feedUrl, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'quokka-tasks' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return toLatestRelease(await res.json(), deps.platform, deps.arch);
    }

    function startDownload(asset: ReleaseAsset, version: string): void {
        const controller = new AbortController();
        download = controller;
        const current = (): boolean => download === controller;
        set({ kind: 'downloading', version, percent: null });
        void (async () => {
            try {
                await fs.mkdir(deps.downloadsDir, { recursive: true });
                const path = await downloadFile({
                    url: asset.url,
                    dir: deps.downloadsDir,
                    name: asset.name,
                    expectedSize: asset.size,
                    fetch: deps.fetch,
                    signal: controller.signal,
                    allowHttp: deps.allowHttp,
                    onProgress: percent => {
                        if (current()) set({ kind: 'downloading', version, percent });
                    },
                });
                if (current()) set({ kind: 'downloaded', version, path });
            } catch (e) {
                if (!current()) return; // replaced by a newer release
                console.warn('Update download failed:', e instanceof Error ? e.message : e);
                set({ kind: 'failed', version });
            } finally {
                if (current()) download = null;
            }
        })();
    }

    return {
        start() {
            setTimeout(() => void checkNow(), deps.firstDelayMs);
            setInterval(() => void checkNow(), CHECK_INTERVAL_MS);
            deps.onResume(() => void checkNow());
        },
        state: () => state,
        act() {
            const s = state;
            if ((s.kind === 'available' || s.kind === 'failed') && release?.asset) startDownload(release.asset, s.version);
            else if (s.kind === 'available-page' && release) deps.openExternal(release.pageUrl);
            else if (s.kind === 'downloaded') deps.showItemInFolder(s.path);
        },
        checkNow,
    };
}

/** GitHub's release JSON → LatestRelease; throws if a field the check needs is missing. */
function toLatestRelease(json: unknown, platform: string, arch: string): LatestRelease {
    const r = json as { tag_name?: unknown; html_url?: unknown; assets?: unknown };
    if (typeof r?.tag_name !== 'string' || typeof r.html_url !== 'string' || !Array.isArray(r.assets)) {
        throw new Error('Unexpected release JSON');
    }
    const assets: ReleaseAsset[] = [];
    for (const a of r.assets as { name?: unknown; size?: unknown; browser_download_url?: unknown }[]) {
        if (typeof a?.name === 'string' && typeof a.browser_download_url === 'string') {
            assets.push({ name: a.name, size: typeof a.size === 'number' ? a.size : 0, url: a.browser_download_url });
        }
    }
    return { version: r.tag_name.replace(/^v/, ''), pageUrl: r.html_url, asset: pickAsset(assets, platform, arch) };
}
