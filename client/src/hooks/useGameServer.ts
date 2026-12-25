import {
	createGameId,
	createGameReporter,
	createWebRtcTransport,
	joinRoom,
	peerId,
	type GameReporter,
	type RoomSession,
	type Transport,
} from '@stefan.inc/game-networking';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HanabiGame, isTerminalStatus } from '../../../shared/game';
import { completedGame } from '../../../shared/history';
import {
	buildRoomMembers,
	createInitialOnlineRoomState,
	nextOnlineRoomState,
	peerIdForUser,
	selectRoomViewState,
	userIdFromPeerId,
	type GameHistoryEntry,
	type RoomDirectoryInfo,
	type RoomMsg,
} from '../../../shared/onlineGame';
import { playerIdForUser } from '../onlineGame';
import { parseRoomCode } from '../roomCodes';
import { storageKeys } from '../utils/constants';
import { LS } from '../utils/utils';
import type {
	HistoryResponse,
	OnlineRoomAction,
	OnlineRoomState,
	RoomDirectoryListing,
	RoomViewState,
	UserRecord,
	UserResponse,
} from '../utils/types';

const apiBase = '/api';

export function getStoredUserId(): number | null {
	const userId = LS.get(storageKeys.serverUserId);
	return typeof userId === 'number' && Number.isInteger(userId) && userId > 0 ? userId : null;
}

function setStoredUserId(userId: number): void {
	LS.set({ [storageKeys.serverUserId]: userId });
}

function formatVersionText(committedAt: string | null): string | null {
	if (!committedAt) return null;

	const date = new Date(committedAt);
	if (Number.isNaN(date.getTime())) return null;

	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	const year = date.getFullYear();
	const hour = String(date.getHours()).padStart(2, '0');
	const minute = String(date.getMinutes()).padStart(2, '0');
	return `version ${month} ${day}, ${year} @ ${hour}:${minute}`;
}

function createClientKey(): string {
	if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function getStoredClientKey(): string | null {
	const storedClientKey = readStoredClientKey();
	if (storedClientKey) return storedClientKey;

	const clientKey = createClientKey();
	LS.set({ [storageKeys.serverClientKey]: clientKey });
	return clientKey;
}

function readStoredClientKey(): string | null {
	const clientKey = LS.get(storageKeys.serverClientKey);
	return typeof clientKey === 'string' && clientKey.trim() ? clientKey : null;
}

let transport: Transport | undefined;
let gameReporter: GameReporter<GameHistoryEntry> | undefined;
const reportSentListeners = new Set<() => void>();

/** The network every room is on. `/signal` only introduces browsers; a room's game never passes through it. */
function network(): Transport {
	transport ??= createWebRtcTransport({ signalUrl: new URL('/signal', window.location.href).href });
	return transport;
}

/** Persistent outbox for finished games; every browser in a room reports under the shared game id. */
function reporter(): GameReporter<GameHistoryEntry> {
	gameReporter ??= createGameReporter<GameHistoryEntry>({
		url: `${apiBase}/games`,
		storage: LS.storage(),
		storageKey: storageKeys.gameReports,
		onSent: () => {
			for (const listener of reportSentListeners) listener();
		},
	});
	return gameReporter;
}

// Flush any finished games left over from a previous session as soon as the app opens.
if (typeof window !== 'undefined') reporter();

type KeptRoom = { code: string; state: OnlineRoomState; version: number };

/** The room this browser last held, to carry on from after a reload or when every player dropped out at once. */
function keptRoom(code: string): { state: OnlineRoomState; version: number } | undefined {
	const kept = LS.get(storageKeys.roomState) as KeptRoom | null | undefined;
	return kept && kept.code === code
		? { state: parseState(kept.state), version: kept.version }
		: undefined;
}

function parseMsg(raw: unknown): RoomMsg {
	const msg = raw as Partial<RoomMsg> | null;
	const action = msg?.action as Partial<OnlineRoomAction> | undefined;
	if (
		msg?.t !== 'action' ||
		typeof action?.type !== 'string' ||
		typeof action.actorId !== 'string'
	) {
		throw new TypeError('not a room message');
	}
	return { t: 'action', action: action as OnlineRoomAction };
}

function parseState(raw: unknown): OnlineRoomState {
	const state = raw as Partial<OnlineRoomState> | null;
	if (!state || !Array.isArray(state.members) || typeof state.phase !== 'string') {
		throw new TypeError('not a room');
	}
	if (state.gameState && !state.gameState.effects) {
		return {
			...(state as OnlineRoomState),
			gameState: HanabiGame.fromState(state.gameState).state,
		};
	}
	return state as OnlineRoomState;
}

function openRoom(
	code: string,
	user: UserRecord,
	create: boolean,
): RoomSession<RoomMsg, null, OnlineRoomState> {
	const resume = keptRoom(code);
	return joinRoom<RoomMsg, null, OnlineRoomState>({
		selfId: peerId(peerIdForUser(user.id)),
		name: user.name,
		transport: network(),
		room: code,
		create,
		parseMsg,
		parsePresence: () => null,
		parseState,
		report: reporter().observe(state => completedGame(code, state)),
		...(resume ? { resume } : {}),
	});
}

export function useCurrentRoomResume(enabled = true) {
	const kept = enabled ? (LS.get(storageKeys.roomState) as KeptRoom | null | undefined) : null;
	return { roomCode: parseRoomCode(kept?.code ?? ''), isLoading: false };
}

/** Takes this browser's user out of a room it is no longer looking at, when anyone is still in it to tell. */
export async function leaveRoomForStoredUser(roomCode: string): Promise<void> {
	const code = parseRoomCode(roomCode);
	const userId = getStoredUserId();
	const kept = LS.get(storageKeys.roomState) as KeptRoom | null | undefined;
	if (kept?.code === code) LS.delete(storageKeys.roomState);
	if (!code || !userId) return;

	const session = openRoom(code, { id: userId, name: 'Player' }, false);
	const leave: OnlineRoomAction = { type: 'leave', actorId: playerIdForUser(userId) };
	await new Promise<void>(resolve => {
		const done = () => {
			clearTimeout(timer);
			resolve();
		};
		const timer = setTimeout(done, 5_000);
		session.on('state', () => {
			session.send({ t: 'action', action: leave });
			// The host answers with the room without this player, which is when the message has surely left.
			setTimeout(done, 500);
		});
		session.on('error', done);
	});
	session.close();
}

export async function readJson<T>(response: Response): Promise<T> {
	const payload = (await response.json()) as T | { error: string };
	if (!response.ok) {
		const message =
			typeof payload === 'object' && payload !== null && 'error' in payload
				? String(payload.error)
				: `Request failed with ${response.status}`;
		throw new Error(message);
	}

	return payload as T;
}

export function useAppVersion(enabled = true) {
	return { versionText: enabled ? formatVersionText(__COMMITTED_AT__) : null };
}

export function useServerUser(name: string, enabled = true) {
	const [user, setUser] = useState<UserRecord | null>(null);
	const [userError, setUserError] = useState<string | null>(null);
	const userRef = useRef<UserRecord | null>(null);
	const inFlightRef = useRef<Promise<UserRecord | null> | null>(null);
	const desiredNameRef = useRef(name);
	desiredNameRef.current = name;
	userRef.current = user;

	const [retry, setRetry] = useState(0);

	// Without a user there is no room, so a request that failed is made again a little later.
	useEffect(() => {
		if (!enabled || !userError) return;
		const timer = window.setTimeout(() => setRetry(count => count + 1), 3_000);
		return () => window.clearTimeout(timer);
	}, [enabled, userError, retry]);

	const ensureUser = useCallback(async (): Promise<UserRecord | null> => {
		if (!enabled) return null;
		// A second caller waits for the request under way, whose failure its first caller reports.
		if (inFlightRef.current) return inFlightRef.current.catch(() => null);

		inFlightRef.current = (async () => {
			const payload = await readJson<UserResponse>(
				await fetch(`${apiBase}/users`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						userId: userRef.current?.id ?? getStoredUserId(),
						clientKey: getStoredClientKey(),
						name: desiredNameRef.current,
					}),
				}),
			);
			setStoredUserId(payload.user.id);
			setUser(payload.user);
			setUserError(null);
			return payload.user;
		})();

		try {
			return await inFlightRef.current;
		} catch (error) {
			setUserError(error instanceof Error ? error.message : 'Unable to connect');
			return null;
		} finally {
			inFlightRef.current = null;
		}
	}, [enabled]);

	return { user, userError, ensureUser, retry };
}

export function useRoomDirectory(enabled = true) {
	const [rooms, setRooms] = useState<RoomDirectoryListing[]>([]);

	useEffect(() => {
		if (!enabled) return;

		return network().watchRooms(listed => {
			setRooms(
				listed
					.flatMap(({ room, info }) => {
						const { players, phase } = (info ?? {}) as Partial<RoomDirectoryInfo>;
						const code = parseRoomCode(room);
						if (!code || !Array.isArray(players) || (phase !== 'lobby' && phase !== 'playing'))
							return [];
						return [{ code, players: players.map(String), phase }];
					})
					.sort((a, b) => a.code.localeCompare(b.code)),
			);
		});
	}, [enabled]);

	return { rooms };
}

export function useGameHistory(enabled = true) {
	const [history, setHistory] = useState<HistoryResponse['games']>([]);

	const reloadHistory = useCallback(async () => {
		if (!enabled) return;

		try {
			await reporter().flush();
			const payload = await readJson<HistoryResponse>(
				await fetch(`${apiBase}/history`, { headers: { Accept: 'application/json' } }),
			);
			setHistory(payload.games);
		} catch {
			setHistory([]);
		}
	}, [enabled]);

	useEffect(() => {
		void reloadHistory();
	}, [reloadHistory]);

	useEffect(() => {
		if (!enabled) return;
		const onSent = () => void reloadHistory();
		reportSentListeners.add(onSent);
		return () => void reportSentListeners.delete(onSent);
	}, [enabled, reloadHistory]);

	return { history, reloadHistory };
}

/**
 * One player's place in a room. A room has no server: every browser in it holds the whole room, one of them hosts
 * it and applies everyone's actions, and when that one leaves another carries on from the room it held.
 */
export function useOnlineRoom(roomCode: string, playerName: string, enabled = true) {
	const { user, userError, ensureUser, retry } = useServerUser(playerName, enabled);
	const [room, setRoom] = useState<RoomViewState | null>(null);
	const [roomError, setRoomError] = useState<string | null>(null);
	const sessionRef = useRef<RoomSession<RoomMsg, null, OnlineRoomState> | null>(null);
	const applyRef = useRef<(action: OnlineRoomAction) => void>(() => {});
	const nameRef = useRef(playerName);
	nameRef.current = playerName;
	// Set once this player leaves, so that the room without them does not sit them back down.
	const leftRef = useRef(false);

	const sitDownRef = useRef<() => void>(() => {});

	useEffect(() => {
		if (enabled && !user) void ensureUser();
	}, [enabled, ensureUser, user, retry]);

	// A new name is told to the room, which renames this player where they sit.
	useEffect(() => {
		sitDownRef.current();
	}, [playerName]);

	useEffect(() => {
		if (!enabled || !user) {
			setRoom(null);
			return;
		}

		const userId = user.id;
		const actorId = playerIdForUser(userId);
		leftRef.current = false;
		const session = openRoom(roomCode, user, true);
		sessionRef.current = session;

		const show = () => {
			const state = session.state;
			if (state) {
				LS.set({ [storageKeys.roomState]: { code: roomCode, state, version: session.version } });
			}
			const live = session.status === 'connected' && state !== undefined;
			setRoom(selectRoomViewState(state ?? null, userId, live ? 'connected' : 'connecting'));
			if (!live || session.role !== 'host') return;

			const terminal = state.gameState ? isTerminalStatus(state.gameState.status) : false;
			const info: RoomDirectoryInfo = {
				players: buildRoomMembers(state.members, state.spectatorIds, state.readyPlayerIds).map(
					member => member.name,
				),
				phase: state.phase,
			};
			session.publish(state.members.length > 0 && !terminal ? info : null);
		};

		// Only the browser that hosts the room changes it.
		const apply = (action: OnlineRoomAction) => {
			const state = session.state ?? createInitialOnlineRoomState();
			const next = nextOnlineRoomState(state, action, {
				createGameId: () => createGameId(roomCode),
			});
			if (next === state && session.state) return;

			session.setState(next);
			show();
		};
		applyRef.current = apply;

		const dispatch = (action: OnlineRoomAction) => {
			if (session.role === 'host') apply(action);
			else session.send({ t: 'action', action });
		};
		// Sits this player down, and renames them where they already sit. It changes nothing otherwise.
		const sitDown = () => {
			if (leftRef.current || session.status !== 'connected') return;
			if (session.role === 'peer' && !session.state) return;
			dispatch({ type: 'join', actorId, userId, name: nameRef.current });
		};

		sitDownRef.current = sitDown;

		const stops = [
			session.on('state', state => {
				setRoomError(null);
				show();
				if (!state.members.some(member => member.id === actorId)) sitDown();
			}),
			session.on('status', () => {
				show();
				sitDown();
			}),
			session.on('role', () => {
				show();
				sitDown();
			}),
			session.on('message', (msg, from) => {
				if (session.role !== 'host') return;
				const sender = userIdFromPeerId(from);
				// A player acts only for themselves.
				if (sender === null || msg.action.actorId !== playerIdForUser(sender)) return;
				if (msg.action.type === 'join' && msg.action.userId !== sender) return;
				apply(msg.action);
			}),
			session.on('error', error => {
				if (error.fatal) {
					setRoomError(
						error.code === 'replaced'
							? 'This room is open in another tab of yours.'
							: error.message,
					);
				}
			}),
		];
		show();
		sitDown();

		return () => {
			for (const stop of stops) stop();
			sitDownRef.current = () => {};
			if (sessionRef.current === session) sessionRef.current = null;
			session.close();
		};
	}, [enabled, roomCode, user]);

	const sendAction = useCallback(
		async (action: OnlineRoomAction): Promise<RoomViewState | null> => {
			const session = sessionRef.current;
			if (!enabled || !session || !user) return null;

			if (action.type === 'leave') leftRef.current = true;
			if (session.role === 'host') applyRef.current(action);
			else if (!session.send({ t: 'action', action })) setRoomError('Reconnecting to the room');
			if (action.type === 'leave') LS.delete(storageKeys.roomState);
			return selectRoomViewState(session.state ?? null, user.id);
		},
		[enabled, user],
	);

	return useMemo(
		() => ({ room, user, error: roomError ?? userError, wasKicked: false, sendAction }),
		[room, roomError, sendAction, user, userError],
	);
}
