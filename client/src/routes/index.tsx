import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { leaveRoomForStoredUser, useCurrentRoomResume } from '../hooks/useGameServer';
import { clearStoredRoomCode, getStoredRoomCode, type AppSearch } from '../navigation';
import { LobbyDirectory } from '../ui/LobbyDirectory';
import { RoomScreen } from '../ui/RoomScreen';

export const Route = createFileRoute('/')({
	validateSearch: search => search as AppSearch,
	component: HomeRoute,
});

function HomeRoute() {
	const { room } = Route.useSearch();
	// The router JSON-parses search values, so ?room=1234 arrives as a number.
	const searchRoom = String(room ?? '');
	const restoredRoom = searchRoom.trim() ? searchRoom : null;
	const storedRoom = restoredRoom ? null : getStoredRoomCode();
	const shouldResumeFromServer = !restoredRoom && !storedRoom;
	const serverResume = useCurrentRoomResume(shouldResumeFromServer);
	const serverRoom = serverResume.roomCode;
	const [dismissedResumeRoom, setDismissedResumeRoom] = useState<string | null>(null);
	const resumeCandidate = storedRoom ?? serverRoom;
	const resumeRoomCode =
		resumeCandidate && resumeCandidate !== dismissedResumeRoom ? resumeCandidate : null;

	if (restoredRoom) {
		return <RoomScreen code={restoredRoom} />;
	}

	return (
		<LobbyDirectory
			resumeRoomCode={resumeRoomCode}
			onLeaveResumeRoom={code => {
				clearStoredRoomCode();
				setDismissedResumeRoom(code);
				void leaveRoomForStoredUser(code).catch(() => {});
			}}
		/>
	);
}
