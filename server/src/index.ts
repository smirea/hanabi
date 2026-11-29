import { handleSignal, SignalHub, type SignalEnv } from '@stefan.inc/game-networking/worker';
import { handleApi } from './api';

export { SignalHub };

type Env = SignalEnv & { DB: D1Database; ASSETS?: Fetcher };

/**
 * The whole deployed app. A room lives in its players' browsers, which `/signal` only introduces to one another: it
 * runs open, since knowing a room's code is what lets a player in. `/api` keeps the users and the finished games, and
 * everything else is the built client.
 */
export default {
	async fetch(request, env): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === '/signal') return handleSignal(request, env, { open: true });
		if (pathname.startsWith('/api/')) return handleApi(request, env.DB);
		return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
	},
} satisfies ExportedHandler<Env>;
