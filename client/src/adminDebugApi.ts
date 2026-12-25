import { readJson } from './hooks/useGameServer';
import type { GameHistoryEntry } from './utils/types';

export interface AdminDebugGame extends GameHistoryEntry {
	id: string;
}

export interface AdminDebugUser {
	id: string;
	userId: number | null;
	name: string;
	gamesPlayed: number;
}

export interface AdminDebugSummary {
	users: AdminDebugUser[];
	games: AdminDebugGame[];
}

async function postAdmin<T>(path: string, body: unknown): Promise<T> {
	return readJson<T>(
		await fetch(`/api/admin/${path}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		}),
	);
}

export async function loadAdminDebugSummary(): Promise<AdminDebugSummary> {
	return readJson<AdminDebugSummary>(
		await fetch('/api/admin/summary', { headers: { Accept: 'application/json' } }),
	);
}

export function deleteAdminUser(input: {
	userId?: number | null;
	name?: string | null;
}): Promise<unknown> {
	return postAdmin('delete-user', input);
}

export function deleteAdminGame(gameId: string): Promise<unknown> {
	return postAdmin('delete-game', { gameId });
}
