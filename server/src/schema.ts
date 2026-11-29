import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	clientKey: text('client_key'),
	name: text('name').notNull(),
	createdAt: text('created_at').notNull(),
	updatedAt: text('updated_at').notNull(),
});

export const games = sqliteTable('games', {
	id: text('id').primaryKey(),
	roomCode: text('room_code').notNull(),
	endedAt: text('ended_at').notNull(),
	entry: text('entry').notNull(),
});
