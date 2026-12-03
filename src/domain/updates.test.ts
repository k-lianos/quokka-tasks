import { describe, expect, test } from 'vitest';
import { isNewer, parseVersion, pickAsset, type ReleaseAsset } from './updates';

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
