import { debugIdFromSearch } from '@stefan.inc/local-storage';
import { createReactLocalStorage } from '@stefan.inc/local-storage/react';
import { storageKeys } from './constants';
import type { StorageKey, StorageValueByKey } from './types';

const LEGACY_STORAGE_PREFIX = 'hanabi.';
export const DEBUG_ID = debugIdFromSearch();

export function getDebugId(): string | null {
	return DEBUG_ID;
}

function legacyStorageKey(key: StorageKey): string {
	const base = `${LEGACY_STORAGE_PREFIX}${key}`;
	const suffix = DEBUG_ID ? `dbg-${encodeURIComponent(DEBUG_ID.slice(0, 64))}` : null;
	return suffix ? `${base}.${suffix}` : base;
}

function readLegacyValue<K extends StorageKey>(key: K): StorageValueByKey[K] | undefined {
	if (typeof window === 'undefined') return undefined;

	const raw = window.localStorage.getItem(legacyStorageKey(key));
	if (raw === null) return undefined;

	try {
		return JSON.parse(raw) as StorageValueByKey[K];
	} catch {
		return raw as StorageValueByKey[K];
	}
}

function getDefaults(): Partial<StorageValueByKey> {
	const defaults: Partial<StorageValueByKey> = {
		[storageKeys.debugMode]: false,
		[storageKeys.playerName]: '',
		[storageKeys.serverUserId]: null,
		[storageKeys.currentRoom]: null,
		[storageKeys.lastLobbySettings]: null,
		[storageKeys.pendingCreatedRoom]: null,
		[storageKeys.darkMode]: false,
		[storageKeys.negativeColorHints]: true,
		[storageKeys.negativeNumberHints]: true,
		[storageKeys.turnSoundEnabled]: true,
		[storageKeys.tibiMode]: false,
		[storageKeys.tvMode]: false,
	};

	for (const key of Object.values(storageKeys)) {
		if (key === storageKeys.gameReports) continue;
		const legacyValue = readLegacyValue(key);
		if (legacyValue !== undefined) {
			defaults[key] = legacyValue as never;
		}
	}

	return defaults;
}

export const { LS, useLocalStorage } = createReactLocalStorage<StorageValueByKey>({
	namespace: 'hanabi',
	debugId: DEBUG_ID,
	getDefaults,
});
