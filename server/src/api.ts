import { desc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { isTerminalStatus, userNameKey } from '../../shared/history';
import {
	sanitizePlayerName,
	type GameHistoryEntry,
	type HistoryResponse,
	type UserRecord,
	type UserResponse,
} from '../../shared/onlineGame';
import { games, users } from './schema';

type Db = ReturnType<typeof drizzle>;
type UserRow = typeof users.$inferSelect;
type StoredGame = GameHistoryEntry & { id: string };
type HistoryUser = { id: string; userId: number | null; name: string; gamesPlayed: number };

class HttpError extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
	}
}

const ROOM_CODE = /^[A-Z]{4}$/;
const GAME_ID = /^[A-Z]{4}:[\w:.-]{1,64}$/;

/**
 * Everything the game keeps outside its players' browsers: who its users are, and the games they finished. A room
 * itself lives in the browsers, which meet through `/signal`.
 */
export async function handleApi(request: Request, database: D1Database): Promise<Response> {
	const db = drizzle(database);
	const { pathname } = new URL(request.url);
	const route = `${request.method} ${pathname.replace(/^\/api/, '')}`;
	try {
		switch (route) {
			case 'GET /status':
				return Response.json({ ok: true });
			case 'POST /users': {
				const body = await readBody<{ userId?: number; clientKey?: string; name?: string }>(
					request,
				);
				const user = await ensureUser(db, body.userId ?? null, body.clientKey, body.name);
				return Response.json({ user } satisfies UserResponse);
			}
			case 'GET /history':
				return Response.json({
					games: (await allGames(db)).map(publicEntry),
				} satisfies HistoryResponse);
			case 'POST /games': {
				const body = await readBody<{ id?: unknown; entry?: unknown }>(request);
				return Response.json(await recordGame(db, body.id, body.entry));
			}
			case 'GET /admin/summary': {
				const all = await allGames(db);
				return Response.json({ users: historyUsers(all), games: all });
			}
			case 'POST /admin/delete-user':
				return Response.json(
					await deleteUser(
						db,
						await readBody<{ userId?: number | null; name?: string | null }>(request),
					),
				);
			case 'POST /admin/delete-game': {
				const { gameId } = await readBody<{ gameId?: string }>(request);
				if (typeof gameId !== 'string' || !gameId) throw new HttpError('Invalid game id', 400);
				const deleted = await db
					.delete(games)
					.where(eq(games.id, gameId))
					.returning({ id: games.id });
				return Response.json({ ok: true, gameId, deleted: deleted.length });
			}
			default:
				return Response.json({ error: 'Not found' }, { status: 404 });
		}
	} catch (error) {
		if (error instanceof HttpError)
			return Response.json({ error: error.message }, { status: error.status });
		console.error(error);
		return Response.json({ error: 'Internal server error' }, { status: 500 });
	}
}

async function readBody<T>(request: Request): Promise<T> {
	try {
		return (await request.json()) as T;
	} catch {
		throw new HttpError('Invalid JSON', 400);
	}
}

function nowIso(): string {
	return new Date().toISOString();
}

async function userById(db: Db, userId: number | null): Promise<UserRow | null> {
	if (!userId || !Number.isInteger(userId) || userId < 1) return null;
	return (await db.select().from(users).where(eq(users.id, userId)).get()) ?? null;
}

async function userByClientKey(db: Db, clientKey: string | null): Promise<UserRow | null> {
	if (!clientKey) return null;
	return (await db.select().from(users).where(eq(users.clientKey, clientKey)).get()) ?? null;
}

async function updateUser(
	db: Db,
	user: UserRow,
	name: string,
	clientKey: string | null,
): Promise<UserRecord> {
	const updates: Partial<typeof users.$inferInsert> = {};
	if (user.name !== name) updates.name = name;
	if (clientKey && !user.clientKey) updates.clientKey = clientKey;
	if (Object.keys(updates).length > 0) {
		await db
			.update(users)
			.set({ ...updates, updatedAt: nowIso() })
			.where(eq(users.id, user.id));
	}
	return { id: user.id, name };
}

/** The user a browser plays as: the one it names, the one its client key belongs to, or a new one. */
async function ensureUser(
	db: Db,
	userId: number | null,
	clientKeyValue: string | null | undefined,
	rawName: string | null | undefined,
): Promise<UserRecord> {
	const name = sanitizePlayerName(rawName ?? '') ?? 'Player';
	const clientKey = clientKeyValue?.trim().slice(0, 128) || null;
	const existing = (await userById(db, userId)) ?? (await userByClientKey(db, clientKey));
	if (existing) return updateUser(db, existing, name, clientKey);

	const timestamp = nowIso();
	try {
		const inserted = await db
			.insert(users)
			.values({ clientKey, name, createdAt: timestamp, updatedAt: timestamp })
			.returning()
			.get();
		return { id: inserted.id, name: inserted.name };
	} catch (error) {
		// Two requests from one browser raced: the other made the user.
		const raced = await userByClientKey(db, clientKey);
		if (raced) return updateUser(db, raced, name, clientKey);
		throw error;
	}
}

async function allGames(db: Db): Promise<StoredGame[]> {
	const rows = await db.select().from(games).orderBy(desc(games.endedAt));
	return rows.map(row => ({ ...(JSON.parse(row.entry) as GameHistoryEntry), id: row.id }));
}

function publicEntry(game: StoredGame): GameHistoryEntry {
	const entry: Partial<StoredGame> = { ...game };
	delete entry.id;
	return entry as GameHistoryEntry;
}

/** Keeps a finished game. The browser hosting a room reports each of its games once; a repeat changes nothing. */
async function recordGame(db: Db, id: unknown, raw: unknown) {
	const entry = raw as Partial<GameHistoryEntry> | null;
	if (
		typeof id !== 'string' ||
		!GAME_ID.test(id) ||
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
		throw new HttpError('Invalid game', 400);
	}
	const text = JSON.stringify(entry);
	if (text.length > 16_384) throw new HttpError('Invalid game', 400);
	await db
		.insert(games)
		.values({ id, roomCode: entry.roomCode, endedAt: entry.endedAt, entry: text })
		.onConflictDoNothing();
	return { ok: true, id };
}

function userIdFromPlayerId(playerId: string): number | null {
	const match = /^player:(\d+)$/.exec(playerId);
	const userId = match ? Number(match[1]) : 0;
	return Number.isInteger(userId) && userId > 0 ? userId : null;
}

/** Everyone who appears in the history, by user id where a game recorded one and by name where it did not. */
function historyUsers(all: StoredGame[]): HistoryUser[] {
	const byKey = new Map<string, HistoryUser>();
	for (const game of all) {
		const seen = new Set<string>();
		const players = game.playerStats.length
			? game.playerStats.map(player => ({ id: player.id, name: player.name }))
			: game.players.map(name => ({ id: `name:${userNameKey(name)}`, name }));
		for (const player of players) {
			const userId = userIdFromPlayerId(player.id);
			const key = userId ? `user:${userId}` : `name:${userNameKey(player.name)}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const existing = byKey.get(key);
			if (existing) existing.gamesPlayed += 1;
			else byKey.set(key, { id: key, userId, name: player.name, gamesPlayed: 1 });
		}
	}
	return [...byKey.values()].sort(
		(a, b) => b.gamesPlayed - a.gamesPlayed || a.name.localeCompare(b.name),
	);
}

/** Removes a user and every game they played, which is how a test player is taken out of the history. */
async function deleteUser(db: Db, input: { userId?: number | null; name?: string | null }) {
	const userId = (await userById(db, input.userId ?? null))?.id ?? null;
	const name = sanitizePlayerName(input.name ?? '');
	if (!userId && !name) throw new HttpError('User id or name is required', 400);

	const everyone = await db.select().from(users);
	const matching = everyone.filter(user =>
		userId ? user.id === userId : userNameKey(user.name) === userNameKey(name ?? ''),
	);
	const ids = new Set(matching.map(user => `player:${user.id}`));
	const nameKey = userId ? null : userNameKey(name ?? '');
	const played = (await allGames(db)).filter(game =>
		game.playerStats.some(player => ids.has(player.id) || userNameKey(player.name) === nameKey),
	);
	if (played.length > 0) {
		await db.delete(games).where(
			inArray(
				games.id,
				played.map(game => game.id),
			),
		);
	}
	if (matching.length > 0) {
		await db.delete(users).where(
			inArray(
				users.id,
				matching.map(user => user.id),
			),
		);
	}
	return {
		ok: true,
		userId,
		name,
		deletedUsers: matching.map(user => ({ id: user.id, name: user.name })),
		deletedGames: played.map(game => game.id),
	};
}
