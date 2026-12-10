import { expect, test } from 'vitest';
import type { Status } from '../shared/types';
import { dayProgress } from './day';
import { makeTicket } from './testUtils';

const D = '2026-11-26';
const mk = (id: string, position: number, status: Status) => makeTicket({ id, date: D, position, status });

test('dayProgress counts completed of all', () => {
    expect(dayProgress([mk('a', 0, 'pending'), mk('b', 1, 'completed'), mk('c', 2, 'completed')], D)).toEqual({ done: 2, total: 3 });
    expect(dayProgress([], D)).toEqual({ done: 0, total: 0 });
});
