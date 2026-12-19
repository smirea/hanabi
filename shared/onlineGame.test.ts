import { expect, test } from 'bun:test';
import { completedGame } from './history';
import { HanabiGame, type PlayerId } from './game';
import {
	applyOnlineRoomAction,
	cloneLobbySettings,
	createInitialOnlineRoomState,
	nextOnlineRoomState,
	reduceOnlineRoomActions,
	type OnlineRoomState,
	type RoomMember,
} from './onlineGame';

const PLAYERS: RoomMember[] = [
	{ id: 'player:1', userId: 1, name: 'Alex' },
	{ id: 'player:2', userId: 2, name: 'Blair' },
	{ id: 'player:3', userId: 3, name: 'Casey' },
];

function createState(overrides: Partial<OnlineRoomState> = {}): OnlineRoomState {
	return { ...createInitialOnlineRoomState(), ...overrides };
}

function ready(state: OnlineRoomState, actorId: PlayerId) {
	return applyOnlineRoomAction(state, { type: 'set-ready', actorId, ready: true });
}

const TWO_PLAYERS_READY = [
	{ type: 'join', actorId: 'player:1', userId: 1, name: 'Alex' },
	{ type: 'join', actorId: 'player:2', userId: 2, name: 'Blair' },
	{ type: 'set-ready', actorId: 'player:1', ready: true },
	{ type: 'set-ready', actorId: 'player:2', ready: true, shuffleSeed: 1234 },
] as const;

test('replaying the same room action log produces the same game', () => {
	const first = reduceOnlineRoomActions(TWO_PLAYERS_READY);
	const second = reduceOnlineRoomActions(TWO_PLAYERS_READY);

	expect(first.gameState).not.toBeNull();
	expect(first.gameState).toEqual(second.gameState);
});

test('any room member can change lobby settings', () => {
	const state = createState({ members: PLAYERS });

	expect(
		applyOnlineRoomAction(state, {
			type: 'set-settings',
			actorId: 'player:2',
			next: { endlessMode: true },
		}),
	).toBeTrue();
	expect(state.settings).toEqual({ ...cloneLobbySettings(), endlessMode: true });
});

test('the game starts only when every seated player is ready, and spectators are not dealt in', () => {
	const state = createState({ members: PLAYERS, spectatorIds: ['player:3'] });

	ready(state, 'player:1');
	expect(state.phase).toBe('lobby');
	ready(state, 'player:2');

	expect(state.phase).toBe('playing');
	expect(state.gameState?.players.map(player => player.id).sort()).toEqual([
		'player:1',
		'player:2',
	]);
});

test('a player who leaves loses their seat, ready mark and spectator mark', () => {
	const state = createState({
		members: PLAYERS.slice(0, 2),
		spectatorIds: ['player:1'],
		readyPlayerIds: ['player:1', 'player:2'],
	});

	applyOnlineRoomAction(state, { type: 'leave', actorId: 'player:1' });

	expect(state.members).toEqual([PLAYERS[1]]);
	expect(state.spectatorIds).toEqual([]);
	expect(state.readyPlayerIds).not.toContain('player:1');
});

test('rejoining a room mid-game keeps the player in their seat', () => {
	const state = reduceOnlineRoomActions([
		...TWO_PLAYERS_READY,
		{ type: 'join', actorId: 'player:1', userId: 1, name: 'Alex' },
	]);

	expect(state.phase).toBe('playing');
	expect(state.members.map(member => member.id)).toEqual(['player:1', 'player:2']);
	expect(state.gameState?.players.map(player => player.id)).toContain('player:1');
});

test('a seated player cannot become a spectator mid-game, but a waiting member can', () => {
	const state = createState({ members: PLAYERS.slice(0, 2) });
	ready(state, 'player:1');
	ready(state, 'player:2');
	state.members.push(PLAYERS[2]);

	expect(
		applyOnlineRoomAction(state, { type: 'set-spectator', actorId: 'player:1', spectator: true }),
	).toBeFalse();
	expect(
		applyOnlineRoomAction(state, { type: 'set-spectator', actorId: 'player:3', spectator: true }),
	).toBeTrue();
	expect(state.spectatorIds).toEqual(['player:3']);
});

test('only the player whose turn it is can act in the game', () => {
	const state = reduceOnlineRoomActions(TWO_PLAYERS_READY);
	const game = state.gameState!;
	const actorId = game.players[game.currentTurnPlayerIndex].id;
	const otherId = game.players.find(player => player.id !== actorId)!.id;
	const cardId = game.players[game.currentTurnPlayerIndex].cards[0];

	expect(
		applyOnlineRoomAction(state, {
			type: 'game-action',
			actorId: otherId,
			action: { type: 'play', actorId: otherId, cardId },
		}),
	).toBeFalse();
	expect(
		applyOnlineRoomAction(state, {
			type: 'game-action',
			actorId,
			action: { type: 'play', actorId, cardId },
		}),
	).toBeTrue();
});

test('a finished game returns to the same lobby only after every seated player votes for a rematch', () => {
	const game = new HanabiGame({
		playerIds: ['player:1', 'player:2'],
		playerNames: ['Alex', 'Blair'],
	});
	game.state.status = 'won';
	const settings = { ...cloneLobbySettings(), includeBlack: true };
	const state = createState({
		phase: 'playing',
		members: PLAYERS,
		settings,
		gameState: game.getSnapshot(),
	});
	const vote = (actorId: PlayerId) =>
		applyOnlineRoomAction(state, { type: 'set-rematch', actorId, rematch: true });

	expect(vote('player:3')).toBeFalse();
	vote('player:1');
	expect(state.phase).toBe('playing');
	vote('player:2');

	expect(state.phase).toBe('lobby');
	expect(state.gameId).toBeNull();
	expect(state.endedAt).toBeNull();
	expect(state.gameState).toBeNull();
	expect(state.members).toEqual(PLAYERS);
	expect(state.settings).toEqual(settings);
});

test('starting a game gives it a shared game id, and finishing records endedAt once', () => {
	const started = reduceOnlineRoomActions(TWO_PLAYERS_READY, {
		createGameId: () => 'KQXM:game-1',
	});
	expect(started.gameId).toBe('KQXM:game-1');
	expect(started.endedAt).toBeNull();

	const game = started.gameState!;
	game.fuseTokensUsed = game.settings.maxFuseTokens - 1;
	const actor = game.players[game.currentTurnPlayerIndex];
	// Force a misplay by putting a 5 in hand while fireworks are at 0.
	const cardId = actor.cards[0];
	game.cards[cardId].number = 5;

	const finished = nextOnlineRoomState(
		started,
		{
			type: 'game-action',
			actorId: actor.id,
			action: { type: 'play', actorId: actor.id, cardId },
		},
		{ now: () => '2026-11-29T12:00:00.000Z' },
	);
	expect(finished.gameState?.status).toBe('lost');
	expect(finished.gameId).toBe('KQXM:game-1');
	expect(finished.endedAt).toBe('2026-11-29T12:00:00.000Z');
	expect(completedGame('KQXM', finished)?.entry.turns).toBe(1);
});

test('an action that changes nothing answers with the same room, and one that does leaves the room it was given untouched', () => {
	const empty = createInitialOnlineRoomState();
	const before = JSON.stringify(empty);
	const joined = nextOnlineRoomState(empty, {
		type: 'join',
		actorId: 'player:1',
		userId: 1,
		name: 'Alex',
	});

	expect(joined.members.map(member => member.name)).toEqual(['Alex']);
	expect(joined.v).toBe(empty.v + 1);
	expect(JSON.stringify(empty)).toBe(before);
	expect(
		nextOnlineRoomState(joined, { type: 'join', actorId: 'player:1', userId: 1, name: 'Alex' }),
	).toBe(joined);
	expect(nextOnlineRoomState(joined, { type: 'set-ready', actorId: 'player:9', ready: true })).toBe(
		joined,
	);
});

test('a member cannot submit a move in the current player’s name', () => {
	const state = reduceOnlineRoomActions(TWO_PLAYERS_READY);
	const game = state.gameState!;
	const actor = game.players[game.currentTurnPlayerIndex];
	const other = game.players.find(player => player.id !== actor.id)!;
	const move = {
		type: 'game-action',
		actorId: other.id,
		action: { type: 'discard', actorId: actor.id, cardId: actor.cards[0] },
	} as const;
	expect(nextOnlineRoomState(state, move)).toBe(state);
	expect(reduceOnlineRoomActions([...TWO_PLAYERS_READY, move]).v).toBe(state.v);
});

test('a shared game id seeds the whole deal when no explicit seed is supplied', () => {
	const actions = [
		...TWO_PLAYERS_READY.slice(0, 3),
		{ type: 'set-ready', actorId: 'player:2', ready: true } as const,
	];
	const env = { createGameId: () => 'KQXM:game-2' };
	expect(reduceOnlineRoomActions(actions, env)).toEqual(reduceOnlineRoomActions(actions, env));
});
