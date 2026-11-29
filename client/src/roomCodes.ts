import { createRoomCode as newRoomCode } from '@stefan.inc/game-networking';
import { ROOM_CODE_LENGTH } from './utils/constants';

export function parseRoomCode(raw: string): string | null {
	const candidate = raw.trim();
	if (!/^[A-Za-z]{4}$/.test(candidate)) {
		return null;
	}

	return candidate.toUpperCase();
}

export function createRoomCode(): string {
	return newRoomCode(ROOM_CODE_LENGTH);
}
