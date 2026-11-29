import { execFileSync } from 'node:child_process';
import { env } from 'node:process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const clientPort = Number(env.CLIENT_PORT ?? 3000);
if (Number.isNaN(clientPort)) throw new Error('CLIENT_PORT must be a valid number');

// The Worker under `wrangler dev`: the API and the signaling the rooms meet through.
const apiUrl = env.VITE_API_URL ?? 'http://localhost:3001';
const allowedHosts = env.CLIENT_HOST ? [env.CLIENT_HOST] : [];

function committedAt(): string | null {
	try {
		return execFileSync('git', ['log', '-1', '--format=%cI'], { encoding: 'utf8' }).trim() || null;
	} catch {
		return null;
	}
}

export default defineConfig({
	define: {
		// When the build's commit was made, shown as the version in the lobby.
		__COMMITTED_AT__: JSON.stringify(committedAt()),
	},
	server: {
		port: clientPort,
		strictPort: true,
		allowedHosts,
		proxy: {
			'/api': { target: apiUrl, changeOrigin: true, secure: false },
			'/signal': { target: apiUrl, ws: true },
		},
	},
	plugins: [react()],
});
