// Rules for the update check: comparing release versions and picking the file to download.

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
