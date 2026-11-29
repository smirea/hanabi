import { storageKeys } from './constants';

export type {
	GameAction,
	GameHistoryEntry,
	GameHistoryPlayerStats,
	HistoryResponse,
	LobbySettings,
	OnlineRoomAction,
	OnlineRoomState,
	RoomDirectoryListing,
	RoomMember,
	RoomMemberView,
	RoomPhase,
	RoomViewState,
	UserRecord,
	UserResponse,
} from '../../../shared/onlineGame';

export type StorageKey = (typeof storageKeys)[keyof typeof storageKeys];

export interface StorageValueByKey {
	debug_mode: boolean;
	player_name: string;
	server_user_id: number | null;
	server_client_key: string;
	current_room: string | null;
	room_state: {
		code: string;
		state: import('../../../shared/onlineGame').OnlineRoomState;
		version: number;
	} | null;
	game_reports: string | null;
	last_lobby_settings: import('../../../shared/onlineGame').LobbySettings | null;
	pending_created_room: string | null;
	dark_mode: boolean;
	negative_color_hints: boolean;
	negative_number_hints: boolean;
	turn_sound_enabled: boolean;
	tibi_mode: boolean;
	tv_mode: boolean;
}

export interface DebugScreenEventDetail {
	screen: DebugScreenName;
	state: import('../../../shared/game').HanabiState;
}

export type DebugScreenName = 'win' | 'lose' | 'game';
