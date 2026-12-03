// Rules for the update check: comparing release versions and picking the file to download.
import type { UpdateState } from '../shared/updates';

/** A file attached to a GitHub Release. */
export interface ReleaseAsset {
    name: string;
    size: number;
    url: string;
}

/** `v1.2.3` or `1.2.3` → `[1, 2, 3]`; anything else (pre-releases included) → `null`. */
export function parseVersion(tag: string): [number, number, number] | null {
    const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Whether `latest` is a higher version than `current`. Unparseable versions are never newer. */
export function isNewer(latest: string, current: string): boolean {
    const a = parseVersion(latest);
    const b = parseVersion(current);
    if (!a || !b) return false;
    for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) return a[i] > b[i];
    }
    return false;
}

/**
 * The release file for this machine (`platform` and `arch` as Node's `process.platform`/`process.arch`):
 * the `.deb` on Linux (the documented install), the `darwin-<arch>` or `win32-<arch>` zip elsewhere.
 */
export function pickAsset(assets: ReleaseAsset[], platform: string, arch: string): ReleaseAsset | null {
    if (platform === 'linux') return assets.find(a => a.name.endsWith('.deb')) ?? null;
    if (platform === 'darwin' || platform === 'win32') {
        return assets.find(a => a.name.endsWith('.zip') && a.name.includes(`${platform}-${arch}`)) ?? null;
    }
    return null;
}

/** The latest published release, as the update check reads it. */
export interface LatestRelease {
    /** Without the `v`, e.g. `0.8.0`. */
    version: string;
    /** The release page on GitHub. */
    pageUrl: string;
    /** The file for this machine, or null if none fits. */
    asset: ReleaseAsset | null;
}

/**
 * The state after a successful check. A release no newer than the running version, or than the one
 * already offered, changes nothing (so a finished download stays finished); a newer one replaces it.
 */
export function applyCheck(state: UpdateState, latest: LatestRelease, current: string): UpdateState {
    if (!isNewer(latest.version, current)) return state;
    if (state.kind !== 'none' && !isNewer(latest.version, state.version)) return state;
    return { kind: latest.asset ? 'available' : 'available-page', version: latest.version };
}
