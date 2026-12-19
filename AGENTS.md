# AGENTS

IMPORTANT: this is a hobby project to be used between friendly friends. It is not a high throughput production critical system. Treat it as a hobby project, always error on the side of simplicity

See `project.md` for overall infrastructure
See `project_animation.md` for what the various animations are and how they are used

## Core Rules

- Use Bun for all tooling: install, dev, build, test, and serve.
- Keep the backend small: a Cloudflare Worker that introduces players and keeps users and finished games is enough.
- Treat `rules.md` as the single source of gameplay truth.
- Build for mobile portrait only.
- Keep gameplay on one screen: avoid multi-screen UX for gameplay. Overlays/drawers are OK for non-critical info (logs/debug) as long as gameplay-critical decisions stay visible.

## Networking

- A room has no server. Every browser in it holds the whole room, one of them hosts it and applies everyone's actions, and when that one leaves another carries on from the room it held. This is `joinRoom` from `@stefan.inc/game-networking` (`~/code/game-networking`); a networking fix that is not about this game is made there and released, never patched in here.
- `shared/onlineGame.ts` owns the room action types, reducer, selectors, and shared constants. `nextOnlineRoomState(state, action)` is what the hosting browser applies: it answers with a new room, or the same one when the action changes nothing.
- `client/src/hooks/useGameServer.ts` owns all client wiring: the room session, sitting down, the directory, and telling the server about a finished game.
- Players are trusted. Every browser holds every hand; the UI hides a player's own cards.
- There is no room host in the game's sense. Any room member can update lobby settings, and starting a game requires all seated players to ready up.
- A browser keeps the room it last held in debug_id-scoped localStorage (`room_state`), with its version, and offers it back when it returns. A room everyone left at once comes back at the newest state anyone held.
- The server issues user ids (`POST /api/users`); the client stores its id in debug_id-scoped localStorage via `server_user_id`. On the network a user is `u<id>`, and in the game `player:<id>`.
- TV mode is room-local spectator state in `spectatorIds`, not player presence metadata.
- The room directory is what each room's host publishes about it: room code plus player names. Do not add extra complexity unless it is clearly needed.
- Room codes are four letters.

## Server

- `server/` is a Cloudflare Worker: `/signal` introduces the browsers of a room to one another (the package's `handleSignal` and `SignalHub`), `/api/*` keeps users and finished games in D1 (`server/src/api.ts`), and everything else is the built client.
- D1 stores users and games. Drizzle table definitions live in `server/src/schema.ts` and the SQL in `server/migrations/`.
- Use Drizzle for all runtime DB operations: select, insert, update, delete, and returning rows. Do not use raw SQL strings for app behavior.
- A finished game carries a shared `gameId` (created on game start with `createGameId`) and `endedAt` in `OnlineRoomState`. Every browser in the room reports it through `createGameReporter` (`PUT /api/games/:id`) backed by a `localStorage` outbox that retries across reloads and outages; the Worker mounts `handleGameReport` and inserts with `onConflictDoNothing()`, so duplicates are ignored. History and stats read `/api/history`.

## Current Status

- The frontend lives in `client/`, shared game/reducer code lives in `shared/`, and the Worker lives in `server/`.
- Stable server user ids are persisted in localStorage and converted to Hanabi player ids as `player:${user.id}`.
- Reconnect works by: user id restored from localStorage + room id from URL `?room=` param -> join the room's session, resuming the kept room -> sit down if not seated.

## UI and State

- Show all gameplay-critical info on the main screen.
- Keep the UI clean and simple: avoid scoreboard-like side info, extra helper copy, or notification-board clutter unless it is strictly required for immediate gameplay decisions.
- Own cards are hidden but hint metadata is always visible.
- Persist clue metadata per card: known color/value and exclusions.
- Client persistence uses `@stefan.inc/local-storage/react` (`LS` and `useLocalStorage` from `client/src/utils/utils.ts`), which namespaces keys by `?debug_id=` / `?DEBUG_ID=`; callers should not touch `localStorage` directly.
- `W` is the white rules suit. The client may render it with a warm high-contrast color, but labels and docs should still call it white.

## Best Practices

- Keep `shared/game.ts` authoritative for gameplay. The host and Local Debug apply moves through `hanabiEngine.step` from the boardgame engine. Use the same checks for client feedback. Keep transient card selections in React.
- Keep room behavior in `shared/onlineGame.ts`; client/server should not fork room-action rules.
- Use `DEBUG.getState()` and `DEBUG.loadState(stateOrJson)` for manual state setup. Loading state switches to Local Debug.
- Do not edit `client/src/routeTree.gen.ts` directly; run `bun run routes:gen` after route changes.

## Testing Guidance

- Run tests with `bun test`. Tests use `bun:test`.
- Tests cover decided gameplay and room rules only, in `shared/game.test.ts` and `shared/onlineGame.test.ts`. UI gets no tests; verify it in the running app.
- Keep stable `data-testid` attributes on interactive controls and critical status fields so browser automation can find them. Format: `section-element` or `entity-id-index`.

## Manual Browser Testing

To test multiplayer locally, open multiple tabs with different `?debug_id=N` query params. Each debug_id gets its own namespaced localStorage, so each tab acts as a separate player from the same browser session.

1. Open `http://localhost:3000/?debug_id=1` — this is player 1
2. Open `http://localhost:3000/?debug_id=2` — this is player 2
3. Create a room from one tab, join it from the other via the lobby directory or by navigating to `/?room=XXXX&debug_id=2`
4. Ready up from every seated player tab and play moves

Key scenarios to verify:

- Any player can change settings in the lobby
- The game starts only after every seated player is ready
- Refreshing a player tab should auto-rejoin the room and restore game state
- Game actions should update other tabs
- Closing the tab that created the room should leave the others playing

## Deployment

- Dev: `bun run dev` runs the Worker under `wrangler dev` with a local database (port 3001) and the client (port 3000), which passes `/api` and `/signal` to it.
- Production is https://hanabi.stf.lol, a Cloudflare Worker with the built client as its assets. CI's `deploy` job deploys it on every push to master, after the checks pass; `bun run deploy` does the same from a Mac with env-manager prod's Cloudflare credentials in the environment (`env-manager run --env prod -- bun run deploy`). `bun run secrets:github` sets the repository secrets CI uses.
