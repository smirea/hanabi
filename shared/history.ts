import { scoreHanabiState, type HanabiState } from './game';
import type { GameHistoryEntry, GameHistoryPlayerStats, OnlineRoomState } from './onlineGame';

export function isTerminalStatus(status: HanabiState['status']): boolean {
	return status === 'won' || status === 'lost' || status === 'finished';
}

export function userNameKey(value: string): string {
	return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Players who appear in the history under more than one name, and the name their games are kept under. */
const playerNameAliases = new Map([['lucia 2', 'Lucia']]);

export function canonicalPlayerName(value: string): string {
	return playerNameAliases.get(userNameKey(value)) ?? value;
}

function playerHistoryStats(game: HanabiState): GameHistoryPlayerStats[] {
	const stats = new Map(
		game.players.map(player => [
			player.id,
			{
				id: player.id,
				name: canonicalPlayerName(player.name),
				hintsGiven: 0,
				hintsReceived: 0,
				plays: 0,
				discards: 0,
			},
		]),
	);

	for (const log of game.logs) {
		if (log.type === 'hint') {
			const actor = stats.get(log.actorId);
			if (actor) actor.hintsGiven += 1;
			const target = stats.get(log.targetId);
			if (target) target.hintsReceived += 1;
			continue;
		}

		if (log.type === 'play') {
			const actor = stats.get(log.actorId);
			if (actor) actor.plays += 1;
			continue;
		}

		if (log.type === 'discard') {
			const actor = stats.get(log.actorId);
			if (actor) actor.discards += 1;
		}
	}

	return [...stats.values()];
}

const ROOM_CODE = /^[A-Z]{4}$/;

/** The shared game id and history entry of a finished room, or null while its game is still going. */
export function completedGame(
	roomCode: string,
	state: OnlineRoomState,
): { id: string; entry: GameHistoryEntry } | null {
	const game = state.gameState;
	if (!state.gameId || !state.endedAt || !game || !isTerminalStatus(game.status)) return null;

	return {
		id: state.gameId,
		entry: {
			roomCode,
			score: scoreHanabiState(game),
			status: game.status,
			endedAt: state.endedAt,
			players: game.players.map(player => canonicalPlayerName(player.name)),
			playerStats: playerHistoryStats(game),
			settings: state.settings,
			turns: game.turn,
			livesRemaining:
				game.status === 'lost' ? 0 : Math.max(0, game.settings.maxFuseTokens - game.fuseTokensUsed),
			hintsRemaining: game.hintTokens,
			maxLives: game.settings.maxFuseTokens,
			maxHints: game.settings.maxHintTokens,
		},
	};
}

export function parseGameHistoryEntry(raw: unknown, id: string): GameHistoryEntry {
	const entry = raw as Partial<GameHistoryEntry> | null;
	if (
		typeof entry !== 'object' ||
		entry === null ||
		typeof entry.roomCode !== 'string' ||
		!ROOM_CODE.test(entry.roomCode) ||
		!id.startsWith(`${entry.roomCode}:`) ||
		typeof entry.score !== 'number' ||
		typeof entry.status !== 'string' ||
		!isTerminalStatus(entry.status) ||
		typeof entry.endedAt !== 'string' ||
		Number.isNaN(Date.parse(entry.endedAt)) ||
		!Array.isArray(entry.players) ||
		!Array.isArray(entry.playerStats)
	) {
		throw new Error('Invalid game');
	}
	return entry as GameHistoryEntry;
}
