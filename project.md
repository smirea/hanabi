# Hanabi Mobile Web - Project Context

## Product Scope

- Mobile-only Hanabi web app.
- Single-screen gameplay UI.
- No in-app text or voice chat.
- Players can coordinate outside the app.

## Rules Source

- Gameplay rules are defined in `rules.md` only.

## Tech Decisions

- Runtime and tooling: Bun.
- UI: React + TypeScript.
- Client runtime: Vite in `client/`.
- Server runtime: a Cloudflare Worker in `server/`.
- Storage: D1 through Drizzle, for users and finished games only.
- Game rules and turns use the framework-free core of `@stefan.inc/boardgame-engine`.
- Multiplayer transport: peer to peer over WebRTC (`@stefan.inc/game-networking`).

## Architecture

- `client/` contains the mobile React app.
- `server/` contains the Worker: signaling for the rooms, the user and history API, and the built client.
- `shared/game.ts` defines Hanabi commands, legality and effects. Online moves and Local Debug use the same `hanabiEngine.step`. A bonus choice pauses the stack before the draw and turn end. Snapshots keep the random generator and pending choice so play can resume after reload.
- `shared/onlineGame.ts` handles seating, lobby settings, ready and rematch votes, and game identity. The shared game id seeds seating and dealing unless a replay supplies a seed.
- A room lives in its players' browsers. One hosts it and applies everyone's actions with the shared reducer, the rest mirror it, and another carries on when the host leaves.
- There are no hosts in the game's sense. Any room member can update lobby settings.
- Game start requires every seated player to ready up.
- Reconnect flow: restore the user id from localStorage, rejoin the room from `?room=` holding the room as last kept, then mirror whoever hosts it.

## Mobile UI Requirements

- Portrait-first design.
- All gameplay-critical data visible on one screen:

1. Fireworks + hints + fuses + deck.
2. Player lanes and card rows.
3. Action row (hint color, hint number, play, discard, menu).

## Card Hint Markings

Each card tracks and renders:

- Known color.
- Known value.
- Excluded colors.
- Excluded values.
- Recent hint indicator.

## Testing Strategy

- `bun:test` covers decided gameplay and room rules in `shared/`. UI is verified in the running app, not with tests.
- Keep `data-testid` on actionable controls and critical status fields, stable and semantic, for browser automation.

## Commands

- `bun run dev` for local development (`client` on port 3000, the Worker on port 3001 by default).
- `bun run build` for production client build output in `client/dist`.
- `bun run preview` to build and run the Worker with the built client on one origin, as deployed.
- `bun run lint`, `bun run typecheck`, `bun run test`.
- Pre-commit hook (lefthook, `.lefthook.yml`): oxlint and oxfmt fix the staged files, while `typecheck` and `test` run over the whole project in parallel. It takes about a second.

## Deployment (Production)

- Runtime target: `https://hanabi.stf.lol`, a Cloudflare Worker (`server/wrangler.jsonc`) with a D1 database named `hanabi`.
- CI: `.github/workflows/ci.yml` runs `lint:ci`, `typecheck`, `test` and `build` as parallel jobs on pull requests and pushes to `master`, and on `master` its `deploy` job then runs `bun run deploy` (build, D1 migrations, `wrangler deploy`) and checks the site answers.
- The Cloudflare credentials live in env-manager prod and reach CI as repository secrets through `bun run secrets:github`.
- Until November 2026 the app ran on the Mac mini behind a Cloudflare tunnel, with a Bun server and SQLite. Its users and finished games were imported into D1.
