import { describe, expect, test } from 'vitest';
import type { UpdateState } from '../shared/updates';
import { applyCheck, isNewer, parseVersion, pickAsset, type LatestRelease, type ReleaseAsset } from './updates';

describe('parseVersion', () => {
    test('reads v-prefixed and bare versions', () => {
        expect(parseVersion('v0.8.0')).toEqual([0, 8, 0]);
        expect(parseVersion('1.10.2')).toEqual([1, 10, 2]);
    });

    test('rejects anything else', () => {
        for (const tag of ['', 'v1.2', 'v1.2.3-beta.1', 'latest', 'v1.2.3.4']) expect(parseVersion(tag)).toBeNull();
    });
});

describe('isNewer', () => {
    test('compares major, minor and patch as numbers', () => {
        expect(isNewer('v0.8.0', '0.7.0')).toBe(true);
        expect(isNewer('v0.10.0', '0.9.9')).toBe(true);
        expect(isNewer('v1.0.0', '0.99.99')).toBe(true);
        expect(isNewer('v0.7.1', '0.7.0')).toBe(true);
    });

    test('same or older is not newer', () => {
        expect(isNewer('v0.7.0', '0.7.0')).toBe(false);
        expect(isNewer('v0.6.9', '0.7.0')).toBe(false);
    });

    test('unparseable versions are never newer', () => {
        expect(isNewer('garbage', '0.7.0')).toBe(false);
        expect(isNewer('v0.8.0', 'garbage')).toBe(false);
    });
});

describe('pickAsset', () => {
    const asset = (name: string): ReleaseAsset => ({ name, size: 1, url: `https://example.com/${name}` });
    const assets = [
        asset('quokka-tasks_0.7.0_amd64.deb'),
        asset('Quokka.Tasks-darwin-arm64-0.7.0.zip'),
        asset('Quokka.Tasks-darwin-x64-0.7.0.zip'),
        asset('Quokka.Tasks-linux-x64-0.7.0.zip'),
        asset('Quokka.Tasks-win32-x64-0.7.0.zip'),
    ];

    test('linux gets the .deb', () => {
        expect(pickAsset(assets, 'linux', 'x64')?.name).toBe('quokka-tasks_0.7.0_amd64.deb');
    });

    test('macOS and Windows get the zip for their CPU', () => {
        expect(pickAsset(assets, 'darwin', 'arm64')?.name).toBe('Quokka.Tasks-darwin-arm64-0.7.0.zip');
        expect(pickAsset(assets, 'darwin', 'x64')?.name).toBe('Quokka.Tasks-darwin-x64-0.7.0.zip');
        expect(pickAsset(assets, 'win32', 'x64')?.name).toBe('Quokka.Tasks-win32-x64-0.7.0.zip');
    });

    test('no fitting file is null', () => {
        expect(pickAsset(assets, 'win32', 'arm64')).toBeNull();
        expect(pickAsset(assets, 'freebsd', 'x64')).toBeNull();
        expect(pickAsset([], 'linux', 'x64')).toBeNull();
    });
});

describe('applyCheck', () => {
    const asset: ReleaseAsset = { name: 'q.deb', size: 1, url: 'https://example.com/q.deb' };
    const latest = (version: string, a: ReleaseAsset | null = asset): LatestRelease => ({
        version,
        pageUrl: `https://example.com/v${version}`,
        asset: a,
    });
    const none: UpdateState = { kind: 'none' };

    test('a newer release with a file is available', () => {
        expect(applyCheck(none, latest('0.8.0'), '0.7.0')).toEqual({ kind: 'available', version: '0.8.0' });
    });

    test('a newer release without a fitting file points at the release page', () => {
        expect(applyCheck(none, latest('0.8.0', null), '0.7.0')).toEqual({ kind: 'available-page', version: '0.8.0' });
    });

    test('the running version or older changes nothing', () => {
        expect(applyCheck(none, latest('0.7.0'), '0.7.0')).toBe(none);
        expect(applyCheck(none, latest('0.6.0'), '0.7.0')).toBe(none);
    });

    test('the same version keeps its progress', () => {
        const downloaded: UpdateState = { kind: 'downloaded', version: '0.8.0', path: '/d/q.deb' };
        expect(applyCheck(downloaded, latest('0.8.0'), '0.7.0')).toBe(downloaded);
        const failed: UpdateState = { kind: 'failed', version: '0.8.0' };
        expect(applyCheck(failed, latest('0.8.0'), '0.7.0')).toBe(failed);
    });

    test('an even newer release replaces one being downloaded', () => {
        const downloading: UpdateState = { kind: 'downloading', version: '0.8.0', percent: 40 };
        expect(applyCheck(downloading, latest('0.9.0'), '0.7.0')).toEqual({ kind: 'available', version: '0.9.0' });
    });
});
