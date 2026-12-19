import {
	shouldPromptForFlamboyantCompletionBonus,
	inspectHint,
	type CardId,
	type HanabiState,
	type PlayerId,
	type Suit,
} from '../../../game';
import type { GameAction } from '../../../utils/types';

export type PendingCardAction = 'play' | 'discard' | 'hint-color' | 'hint-number' | null;

export type ResolvedCardSelection =
	| { kind: 'noop' }
	| { kind: 'wild-color-picker'; targetPlayerId: PlayerId }
	| { kind: 'completion-bonus-picker'; cardId: CardId }
	| { kind: 'redundant-hint'; touchedCardIds: CardId[] }
	| { kind: 'invalid-color-hint'; cardId: CardId }
	| { kind: 'action'; action: GameAction };

export function resolveCardSelectionAction({
	state,
	actorId,
	pendingAction,
	playerId,
	cardId,
}: {
	state: HanabiState;
	actorId: PlayerId;
	pendingAction: PendingCardAction;
	playerId: PlayerId;
	cardId: CardId;
}): ResolvedCardSelection {
	if (state.pendingBonus) {
		if (state.pendingBonus.effect === 'free-color-hint') pendingAction = 'hint-color';
		else if (state.pendingBonus.effect === 'free-number-hint') pendingAction = 'hint-number';
		else return { kind: 'noop' };
	}
	if (!pendingAction) {
		return { kind: 'noop' };
	}

	const currentPlayer = state.players[state.currentTurnPlayerIndex];
	if (!currentPlayer || currentPlayer.id !== actorId) {
		return { kind: 'noop' };
	}

	const selectedCard = state.cards[cardId];
	if (!selectedCard) {
		return { kind: 'noop' };
	}

	if (pendingAction === 'play') {
		if (playerId !== actorId) {
			return { kind: 'noop' };
		}

		if (shouldPromptForFlamboyantCompletionBonus(state, selectedCard)) {
			return { kind: 'completion-bonus-picker', cardId };
		}

		return {
			kind: 'action',
			action: {
				type: 'play',
				actorId,
				cardId,
			},
		};
	}

	if (pendingAction === 'discard') {
		if (playerId !== actorId) {
			return { kind: 'noop' };
		}

		return {
			kind: 'action',
			action: {
				type: 'discard',
				actorId,
				cardId,
			},
		};
	}

	if (pendingAction === 'hint-color') {
		if (playerId === actorId) {
			return { kind: 'noop' };
		}

		if (selectedCard.suit === 'M') {
			return { kind: 'wild-color-picker', targetPlayerId: playerId };
		}

		if (selectedCard.suit === 'K') {
			return { kind: 'invalid-color-hint', cardId };
		}

		return resolveDirectColorHintAction({
			state,
			actorId,
			targetPlayerId: playerId,
			suit: selectedCard.suit,
		});
	}
	if (playerId === actorId) {
		return { kind: 'noop' };
	}

	const { redundant, touchedCardIds } = inspectHint(state, playerId, {
		hintType: 'number',
		number: selectedCard.number,
	});
	if (redundant) {
		return { kind: 'redundant-hint', touchedCardIds };
	}

	return {
		kind: 'action',
		action: {
			type: state.pendingBonus ? 'bonus-hint-number' : 'hint-number',
			actorId,
			targetPlayerId: playerId,
			number: selectedCard.number,
		},
	};
}

export type ResolvedDirectColorHint =
	| { kind: 'noop' }
	| { kind: 'redundant-hint'; touchedCardIds: CardId[] }
	| { kind: 'action'; action: GameAction };

export function resolveDirectColorHintAction({
	state,
	actorId,
	targetPlayerId,
	suit,
}: {
	state: HanabiState;
	actorId: PlayerId;
	targetPlayerId: PlayerId;
	suit: Suit;
}): ResolvedDirectColorHint {
	if (suit === 'M' || suit === 'K') {
		return { kind: 'noop' };
	}

	const currentPlayer = state.players[state.currentTurnPlayerIndex];
	if (!currentPlayer || currentPlayer.id !== actorId || targetPlayerId === actorId) {
		return { kind: 'noop' };
	}

	const { redundant, touchedCardIds } = inspectHint(state, targetPlayerId, {
		hintType: 'color',
		suit,
	});
	if (redundant) {
		return { kind: 'redundant-hint', touchedCardIds };
	}

	return {
		kind: 'action',
		action: {
			type: state.pendingBonus ? 'bonus-hint-color' : 'hint-color',
			actorId,
			targetPlayerId,
			suit,
		},
	};
}
