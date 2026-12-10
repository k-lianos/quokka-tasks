import type { Ticket } from '../shared/types';

// Rules for the Day view.

export function dayProgress(tickets: Ticket[], date: string): { done: number; total: number } {
    const day = tickets.filter(t => t.date === date);
    return { done: day.filter(t => t.status === 'completed').length, total: day.length };
}
