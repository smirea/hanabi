CREATE TABLE users (
	id integer PRIMARY KEY AUTOINCREMENT,
	client_key text,
	name text NOT NULL,
	created_at text NOT NULL,
	updated_at text NOT NULL
);
CREATE UNIQUE INDEX users_client_key_idx ON users(client_key) WHERE client_key IS NOT NULL;

-- A finished game, as the browser that hosted its room reported it. `entry` is its GameHistoryEntry as JSON.
CREATE TABLE games (
	id text PRIMARY KEY,
	room_code text NOT NULL,
	ended_at text NOT NULL,
	entry text NOT NULL
);
CREATE INDEX games_ended_at_idx ON games(ended_at);
