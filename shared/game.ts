import {
	advanceTurn,
	createTurnState,
	createStackEngine,
	emitFrames,
	resolveStack,
	type ResolveStackOptions,
	createRng,
	nextInt,
	shuffle,
	type RngState,
} from '@stefan.inc/boardgame-engine';

export const SUITS = ['R', 'Y', 'G', 'B', 'W', 'M', 'K'] as const;
export const BASE_SUITS = ['R', 'Y', 'G', 'B', 'W'] as const;
export const CARD_NUMBERS = [1, 2, 3, 4, 5] as const;
const BLACK_FIREWORK_NUMBERS = [5, 4, 3, 2, 1] as const;

export type Suit = (typeof SUITS)[number];
export type CardNumber = (typeof CARD_NUMBERS)[number];
export type CardId = string;
export type PlayerId = string;

export type GameAction =
	| {
			type: 'play';
			actorId: PlayerId;
			cardId: string;
			completionBonus?: CompletionBonusChoice;
	  }
	| { type: 'discard'; actorId: PlayerId; cardId: string }
	| { type: 'hint-color'; actorId: PlayerId; targetPlayerId: PlayerId; suit: Suit }
	| {
			type: 'hint-number';
			actorId: PlayerId;
			targetPlayerId: PlayerId;
			number: CardNumber;
	  }
	| { type: 'bonus-hint-color'; actorId: PlayerId; targetPlayerId: PlayerId; suit: Suit }
	| {
			type: 'bonus-hint-number';
			actorId: PlayerId;
			targetPlayerId: PlayerId;
			number: CardNumber;
	  }
	| { type: 'bonus-shuffle-discard'; actorId: PlayerId; cardId: string }
	| { type: 'bonus-play-discard'; actorId: PlayerId; cardId: string };

export type GameStatus = 'active' | 'last_round' | 'won' | 'lost' | 'finished';
type TerminalGameStatus = Extract<GameStatus, 'won' | 'lost' | 'finished'>;
type EndReason =
	| 'all_fireworks_completed'
	| 'fuse_limit_reached'
	| 'final_round_complete'
	| 'indispensable_card_discarded'
	| 'no_legal_actions_left'
	| 'no_valid_plays_left';

export type FlamboyantBonus =
	| 'gain-hint'
	| 'recover-fuse-and-gain-hint'
	| 'free-color-hint'
	| 'free-number-hint'
	| 'shuffle-discard'
	| 'play-discard';
export type CompletionBonusChoice = 'flamboyant' | 'hint';

export interface PendingFlamboyantBonus {
	effect: FlamboyantBonus;
	actorId: PlayerId;
	actorName: string;
	sourceCardId: CardId | null;
	sourceSuit: Suit | null;
	sourceNumber: CardNumber | null;
}

export interface CardHints {
	color: Suit | null;
	number: CardNumber | null;
	notColors: Suit[];
	notNumbers: CardNumber[];
	recentlyHinted: boolean;
}

export interface Card {
	id: CardId;
	suit: Suit;
	number: CardNumber;
	hints: CardHints;
}

export interface Player {
	id: PlayerId;
	name: string;
	cards: CardId[];
}

interface HintLog {
	id: string;
	turn: number;
	type: 'hint';
	actorId: PlayerId;
	actorName: string;
	targetId: PlayerId;
	targetName: string;
	hintType: 'color' | 'number';
	suit: Suit | null;
	number: CardNumber | null;
	touchedCardIds: CardId[];
	free?: boolean;
}

interface PlayLog {
	id: string;
	turn: number;
	type: 'play';
	actorId: PlayerId;
	actorName: string;
	cardId: CardId;
	suit: Suit;
	number: CardNumber;
	success: boolean;
	gainedHint: boolean;
	fuseTokensUsed: number;
}

interface DiscardLog {
	id: string;
	turn: number;
	type: 'discard';
	actorId: PlayerId;
	actorName: string;
	cardId: CardId;
	suit: Suit;
	number: CardNumber;
	gainedHint: boolean;
}

interface DrawLog {
	id: string;
	turn: number;
	type: 'draw';
	actorId: PlayerId;
	actorName: string;
	cardId: CardId;
	remainingDeck: number;
}

interface StatusLog {
	id: string;
	turn: number;
	type: 'status';
	status: TerminalGameStatus;
	reason: EndReason;
	score: number;
}

interface BonusLog {
	id: string;
	turn: number;
	type: 'bonus';
	actorId: PlayerId;
	actorName: string;
	effect: FlamboyantBonus;
	cardId: CardId | null;
	suit: Suit | null;
	number: CardNumber | null;
	targetId: PlayerId | null;
	targetName: string | null;
	gainedHint: boolean;
	recoveredFuse: boolean;
	skipped: boolean;
}

export type GameLogEntry = HintLog | PlayLog | DiscardLog | DrawLog | StatusLog | BonusLog;

export interface GameSettings {
	includeMulticolor: boolean;
	includeBlack: boolean;
	includeFlamboyants: boolean;
	multicolorShortDeck: boolean;
	multicolorWildHints: boolean;
	endlessMode: boolean;
	activeSuits: Suit[];
	maxHintTokens: number;
	maxFuseTokens: number;
	handSize: number;
}

export interface LastRoundState {
	turnsRemaining: number;
	finalPlayerId: PlayerId;
}

export interface HanabiState {
	rng: RngState;
	effects: Effect[];
	players: Player[];
	currentTurnPlayerIndex: number;
	cards: Record<CardId, Card>;
	drawDeck: CardId[];
	discardPile: CardId[];
	fireworks: Record<Suit, CardId[]>;
	hintTokens: number;
	fuseTokensUsed: number;
	status: GameStatus;
	lastRound: LastRoundState | null;
	logs: GameLogEntry[];
	turn: number;
	nextLogId: number;
	settings: GameSettings;
	bonusTileDeck: FlamboyantBonus[];
	bonusTileDiscard: FlamboyantBonus[];
	pendingBonus: PendingFlamboyantBonus | null;
}

interface CardSeed {
	suit: Suit;
	number: CardNumber;
}

interface NewGameInput {
	playerNames?: string[];
	playerIds?: string[];
	includeMulticolor?: boolean;
	includeBlack?: boolean;
	includeFlamboyants?: boolean;
	multicolorShortDeck?: boolean;
	multicolorWildHints?: boolean;
	endlessMode?: boolean;
	maxHintTokens?: number;
	maxFuseTokens?: number;
	startingPlayerIndex?: number;
	deck?: CardSeed[];
	bonusTiles?: FlamboyantBonus[];
	shuffleSeed?: number;
}

const CARD_COPIES: Record<CardNumber, number> = {
	1: 3,
	2: 2,
	3: 2,
	4: 2,
	5: 1,
};

const BLACK_CARD_COPIES: Record<CardNumber, number> = {
	1: 1,
	2: 2,
	3: 2,
	4: 2,
	5: 3,
};

const FLAMBOYANT_BONUSES: readonly FlamboyantBonus[] = [
	'gain-hint',
	'recover-fuse-and-gain-hint',
	'free-color-hint',
	'free-number-hint',
	'shuffle-discard',
	'play-discard',
];

export interface PerspectiveCard {
	id: CardId;
	suit: Suit | null;
	number: CardNumber | null;
	hints: CardHints;
	isHiddenFromViewer: boolean;
}

export interface PerspectivePlayer {
	id: PlayerId;
	name: string;
	cards: PerspectiveCard[];
	isViewer: boolean;
	isCurrentTurn: boolean;
}

export type PerspectiveCountsByNumber = Record<CardNumber, number>;
export type PerspectiveCountsBySuit = Record<Suit, PerspectiveCountsByNumber>;

export interface HanabiPerspectiveState {
	viewerId: PlayerId;
	currentTurnPlayerId: PlayerId;
	players: PerspectivePlayer[];
	hintTokens: number;
	maxHintTokens: number;
	fuseTokensUsed: number;
	maxFuseTokens: number;
	drawDeckCount: number;
	status: GameStatus;
	lastRound: LastRoundState | null;
	turn: number;
	score: number;
	activeSuits: Suit[];
	logs: GameLogEntry[];
	fireworksHeights: Record<Suit, number>;
	knownUnavailableCounts: PerspectiveCountsBySuit;
	knownRemainingCounts: PerspectiveCountsBySuit;
	bonusTileDeckCount: number;
	pendingBonus: PendingFlamboyantBonus | null;
}

export function isBlackSuit(suit: Suit): boolean {
	return suit === 'K';
}

export function getFireworkCardNumbers(suit: Suit): readonly CardNumber[] {
	return isBlackSuit(suit) ? BLACK_FIREWORK_NUMBERS : CARD_NUMBERS;
}

export function getNextFireworkNumber(suit: Suit, height: number): CardNumber | null {
	return getFireworkCardNumbers(suit)[height] ?? null;
}

export function isFireworkCardPlayed(suit: Suit, number: CardNumber, height: number): boolean {
	return getFireworkCardNumbers(suit).slice(0, height).includes(number);
}

export function isFireworkCompletionCard(suit: Suit, number: CardNumber): boolean {
	const order = getFireworkCardNumbers(suit);
	return number === order[order.length - 1];
}

export function canTriggerFlamboyantBonus(
	state: Pick<HanabiState, 'settings' | 'bonusTileDeck' | 'fireworks'>,
	card: Pick<Card, 'suit' | 'number'>,
): boolean {
	return (
		state.settings.includeFlamboyants &&
		state.bonusTileDeck.length > 0 &&
		isFireworkCompletionCard(card.suit, card.number) &&
		getNextFireworkNumber(card.suit, state.fireworks[card.suit].length) === card.number
	);
}

export function shouldPromptForFlamboyantCompletionBonus(
	state: Pick<HanabiState, 'settings' | 'bonusTileDeck' | 'fireworks'>,
	card: Pick<Card, 'suit' | 'number'>,
): boolean {
	return canTriggerFlamboyantBonus(state, card) && (card.suit === 'M' || isBlackSuit(card.suit));
}

export function getCardCopies(
	suit: Suit,
	number: CardNumber,
	multicolorShortDeck: boolean,
): number {
	if (suit === 'M' && multicolorShortDeck) {
		return 1;
	}

	if (isBlackSuit(suit)) {
		return BLACK_CARD_COPIES[number];
	}

	return CARD_COPIES[number];
}

export function scoreHanabiState(state: Pick<HanabiState, 'fireworks' | 'settings'>): number {
	const rawScore = state.settings.activeSuits.reduce((sum, suit) => {
		return suit === 'K' ? sum : sum + state.fireworks[suit].length;
	}, 0);
	const blackPenalty = state.settings.activeSuits.includes('K')
		? CARD_NUMBERS.length - state.fireworks.K.length
		: 0;

	return Math.max(0, rawScore - blackPenalty);
}

function getActiveSuits(includeMulticolor: boolean, includeBlack: boolean): Suit[] {
	return [
		...BASE_SUITS,
		...(includeMulticolor ? (['M'] as const) : []),
		...(includeBlack ? (['K'] as const) : []),
	];
}

function deepClone<T>(value: T): T {
	return structuredClone(value);
}

function emptyHints(): CardHints {
	return { color: null, number: null, notColors: [], notNumbers: [], recentlyHinted: false };
}

function createEmptyCountsBySuit(): PerspectiveCountsBySuit {
	return {
		R: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
		Y: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
		G: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
		B: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
		W: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
		M: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
		K: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
	};
}

/** Copies of each card that can be seen, and how many are therefore still unaccounted for. */
export function getKnownCardCounts(
	knownCards: Array<Card | undefined>,
	multicolorShortDeck: boolean,
): {
	knownUnavailableCounts: PerspectiveCountsBySuit;
	knownRemainingCounts: PerspectiveCountsBySuit;
} {
	const knownUnavailableCounts = createEmptyCountsBySuit();
	for (const card of knownCards) {
		if (card) knownUnavailableCounts[card.suit][card.number] += 1;
	}

	const knownRemainingCounts = createEmptyCountsBySuit();
	for (const suit of SUITS) {
		for (const number of CARD_NUMBERS) {
			knownRemainingCounts[suit][number] = Math.max(
				0,
				getCardCopies(suit, number, multicolorShortDeck) - knownUnavailableCounts[suit][number],
			);
		}
	}

	return { knownUnavailableCounts, knownRemainingCounts };
}

function addUnique<T>(target: T[], value: T): void {
	if (!target.includes(value)) {
		target.push(value);
	}
}

type Hint = { hintType: 'color'; suit: Suit } | { hintType: 'number'; number: CardNumber };

function matchesHint(card: Card, hint: Hint): boolean {
	if (hint.hintType === 'number') return card.number === hint.number;
	return (
		BASE_SUITS.some(suit => suit === hint.suit) && (card.suit === hint.suit || card.suit === 'M')
	);
}

export function inspectHint(state: HanabiState, targetPlayerId: PlayerId, hint: Hint) {
	const hand = state.players.find(player => player.id === targetPlayerId)?.cards ?? [];
	const touchedCardIds = hand.filter(id => matchesHint(state.cards[id], hint));
	const redundant = hand.every(id => {
		const { hints } = state.cards[id];
		const touched = touchedCardIds.includes(id);
		if (hint.hintType === 'number') {
			return touched ? hints.number === hint.number : hints.notNumbers.includes(hint.number);
		}
		return touched
			? hints.color === hint.suit || hints.color === 'M'
			: hints.notColors.includes(hint.suit);
	});
	return { touchedCardIds, redundant };
}

function hasLegalHint(state: HanabiState, actorId: PlayerId, kind?: Hint['hintType']): boolean {
	return state.players.some(target => {
		if (target.id === actorId || !target.cards.length) return false;
		const legal = (hint: Hint) => {
			const { touchedCardIds, redundant } = inspectHint(state, target.id, hint);
			return touchedCardIds.length > 0 && !redundant;
		};
		return (
			(kind !== 'number' && BASE_SUITS.some(suit => legal({ hintType: 'color', suit }))) ||
			(kind !== 'color' && CARD_NUMBERS.some(number => legal({ hintType: 'number', number })))
		);
	});
}

function canAct(state: HanabiState, player: Player): boolean {
	return player.cards.length > 0 || (state.hintTokens > 0 && hasLegalHint(state, player.id));
}

function advancePlayer(state: HanabiState): void {
	const turns = createTurnState(
		state.players.map(p => p.id),
		{ startingSeat: currentPlayer(state).id },
	);
	turns.skipped = state.players.filter(p => !canAct(state, p)).map(p => p.id);
	advanceTurn(turns);
	state.currentTurnPlayerIndex = turns.activeIndex;
}

function currentPlayer(state: HanabiState): Player {
	return state.players[state.currentTurnPlayerIndex];
}

export function isTerminalStatus(status: GameStatus): status is TerminalGameStatus {
	return status === 'won' || status === 'lost' || status === 'finished';
}

function playable(state: HanabiState, card: Card): boolean {
	return getNextFireworkNumber(card.suit, state.fireworks[card.suit].length) === card.number;
}

function checkAction(state: HanabiState, action: GameAction): string | null {
	if (isTerminalStatus(state.status)) return 'Game is over';
	const actor = currentPlayer(state);
	if (!actor || actor.id !== action.actorId) return 'Not your turn';
	const bonus = state.pendingBonus?.effect;
	switch (action.type) {
		case 'play':
		case 'discard':
			if (bonus) return 'Resolve the bonus tile first';
			if (!actor.cards.includes(action.cardId)) return 'Choose a card from your hand';
			return null;
		case 'hint-color':
		case 'hint-number':
		case 'bonus-hint-color':
		case 'bonus-hint-number': {
			const expected =
				action.type === 'bonus-hint-color'
					? 'free-color-hint'
					: action.type === 'bonus-hint-number'
						? 'free-number-hint'
						: undefined;
			if (bonus !== expected) return 'Wrong clue for this turn';
			if (!bonus && state.hintTokens <= 0) return 'No hint tokens';
			if (action.targetPlayerId === actor.id) return 'Cannot target yourself';
			const { touchedCardIds, redundant } = inspectHint(
				state,
				action.targetPlayerId,
				hintOf(action),
			);
			if (!touchedCardIds.length) return 'Hint must touch at least one card';
			return redundant ? 'Hint would provide no new information' : null;
		}
		case 'bonus-shuffle-discard':
		case 'bonus-play-discard':
			if (!state.discardPile.includes(action.cardId)) return 'Choose a discard';
			if (action.type === 'bonus-shuffle-discard')
				return bonus === 'shuffle-discard' ? null : 'No shuffle bonus';
			if (bonus !== 'play-discard' && !(bonus === 'shuffle-discard' && !state.drawDeck.length))
				return 'No play bonus';
			return playable(state, state.cards[action.cardId]) ? null : 'Discard cannot be played';
		default:
			return 'Unknown action';
	}
}

type HintAction = Extract<GameAction, { targetPlayerId: PlayerId }>;

function isHintAction(action: GameAction): action is HintAction {
	return (
		action.type === 'hint-color' ||
		action.type === 'hint-number' ||
		action.type === 'bonus-hint-color' ||
		action.type === 'bonus-hint-number'
	);
}

function hintOf(action: HintAction): Hint {
	return action.type === 'hint-color' || action.type === 'bonus-hint-color'
		? { hintType: 'color', suit: action.suit }
		: { hintType: 'number', number: action.number };
}

function logId(state: HanabiState): string {
	return 'log-' + String(state.nextLogId++).padStart(4, '0');
}

function giveHint(state: HanabiState, action: HintAction, free: boolean): void {
	const actor = currentPlayer(state);
	const target = state.players.find(player => player.id === action.targetPlayerId)!;
	const hint = hintOf(action);
	const { touchedCardIds } = inspectHint(state, target.id, hint);
	if (!free) state.hintTokens--;
	for (const id of target.cards) {
		const { hints } = state.cards[id];
		const touched = touchedCardIds.includes(id);
		hints.recentlyHinted = touched;
		if (hint.hintType === 'number') {
			if (touched) hints.number = hint.number;
			else addUnique(hints.notNumbers, hint.number);
		} else if (touched) {
			hints.color = hints.color && hints.color !== hint.suit ? 'M' : hint.suit;
		} else addUnique(hints.notColors, hint.suit);
	}
	state.logs.push({
		type: 'hint',
		id: logId(state),
		turn: state.turn,
		actorId: actor.id,
		actorName: actor.name,
		targetId: target.id,
		targetName: target.name,
		hintType: hint.hintType,
		suit: hint.hintType === 'color' ? hint.suit : null,
		number: hint.hintType === 'number' ? hint.number : null,
		touchedCardIds,
		...(free ? { free: true } : {}),
	});
}

function gainHint(state: HanabiState): boolean {
	if (state.hintTokens >= state.settings.maxHintTokens) return false;
	state.hintTokens++;
	return true;
}

function endGame(state: HanabiState, status: TerminalGameStatus, reason: EndReason): void {
	state.status = status;
	state.logs.push({
		type: 'status',
		id: logId(state),
		turn: state.turn,
		status,
		reason,
		score: scoreHanabiState(state),
	});
}

function allComplete(state: HanabiState) {
	return state.settings.activeSuits.every(
		suit => state.fireworks[suit].length === CARD_NUMBERS.length,
	);
}

function remainingCards(state: HanabiState) {
	return [...state.drawDeck, ...state.players.flatMap(player => player.cards)].map(
		id => state.cards[id],
	);
}

function perfectionPossible(state: HanabiState) {
	const remaining = remainingCards(state);
	return state.settings.activeSuits.every(suit =>
		getFireworkCardNumbers(suit)
			.slice(state.fireworks[suit].length)
			.every(number => remaining.some(card => card.suit === suit && card.number === number)),
	);
}

function checkEnd(state: HanabiState): void {
	if (isTerminalStatus(state.status) || state.pendingBonus) return;
	if (allComplete(state)) endGame(state, 'won', 'all_fireworks_completed');
	else if (state.players.every(player => !player.cards.length))
		endGame(state, 'finished', 'no_legal_actions_left');
	else if (
		!state.settings.endlessMode &&
		!remainingCards(state).some(card => playable(state, card))
	)
		endGame(state, 'finished', 'no_valid_plays_left');
}

function logBonus(
	state: HanabiState,
	effect: FlamboyantBonus,
	options: { card?: Card; gainedHint?: boolean; recoveredFuse?: boolean; skipped?: boolean } = {},
) {
	const actor = currentPlayer(state);
	state.logs.push({
		type: 'bonus',
		id: logId(state),
		turn: state.turn,
		actorId: actor.id,
		actorName: actor.name,
		effect,
		cardId: options.card?.id ?? null,
		suit: options.card?.suit ?? null,
		number: options.card?.number ?? null,
		targetId: null,
		targetName: null,
		gainedHint: options.gainedHint ?? false,
		recoveredFuse: options.recoveredFuse ?? false,
		skipped: options.skipped ?? false,
	});
}

type Effect = { t: 'reveal'; cardId: CardId } | { t: 'choose' } | { t: 'draw' } | { t: 'finish' };

function revealBonus(state: HanabiState, card: Card) {
	const effect = state.bonusTileDeck.shift()!;
	state.bonusTileDiscard.push(effect);
	if (effect === 'gain-hint' || effect === 'recover-fuse-and-gain-hint') {
		const recoveredFuse = effect === 'recover-fuse-and-gain-hint' && state.fuseTokensUsed > 0;
		if (recoveredFuse) state.fuseTokensUsed--;
		logBonus(state, effect, { gainedHint: gainHint(state), recoveredFuse });
		return;
	}
	const actor = currentPlayer(state);
	state.pendingBonus = {
		effect,
		actorId: actor.id,
		actorName: actor.name,
		sourceCardId: card.id,
		sourceSuit: card.suit,
		sourceNumber: card.number,
	};
	emitFrames(state.effects, { t: 'choose' });
}

function skipImpossibleBonus(state: HanabiState): boolean {
	const { effect, actorId } = state.pendingBonus!;
	if (effect === 'free-color-hint' && hasLegalHint(state, actorId, 'color')) return false;
	if (effect === 'free-number-hint' && hasLegalHint(state, actorId, 'number')) return false;
	if (effect === 'shuffle-discard' && state.discardPile.length) return false;
	if (effect === 'play-discard' && state.discardPile.some(id => playable(state, state.cards[id])))
		return false;
	logBonus(state, effect, { skipped: true });
	state.pendingBonus = null;
	return true;
}

function applyAction(state: HanabiState, action: GameAction): void {
	const actor = currentPlayer(state);
	// A bonus continues the original play, with its draw and turn end still on the stack.
	const free = !!state.pendingBonus;
	if (free) {
		state.effects.pop();
		state.pendingBonus = null;
	} else {
		for (const card of Object.values(state.cards)) card.hints.recentlyHinted = false;
	}
	if (isHintAction(action)) {
		giveHint(state, action, free);
		if (!free) emitFrames(state.effects, { t: 'finish' });
		return;
	}
	const card = state.cards[action.cardId];
	if (free) state.discardPile.splice(state.discardPile.indexOf(card.id), 1);
	else actor.cards.splice(actor.cards.indexOf(card.id), 1);

	const log = {
		turn: state.turn,
		actorId: actor.id,
		actorName: actor.name,
		cardId: card.id,
		suit: card.suit,
		number: card.number,
	};
	if (action.type === 'bonus-shuffle-discard') {
		card.hints = emptyHints();
		state.drawDeck.splice(nextInt(state.rng, state.drawDeck.length + 1), 0, card.id);
		logBonus(state, 'shuffle-discard', { card });
		return;
	}
	if (action.type === 'discard') {
		state.discardPile.push(card.id);
		state.logs.push({ ...log, id: logId(state), type: 'discard', gainedHint: gainHint(state) });
	} else {
		const success = playable(state, card);
		const useTile =
			canTriggerFlamboyantBonus(state, card) &&
			!(
				action.type === 'play' &&
				action.completionBonus === 'hint' &&
				shouldPromptForFlamboyantCompletionBonus(state, card)
			);
		if (success) state.fireworks[card.suit].push(card.id);
		else {
			state.discardPile.push(card.id);
			state.fuseTokensUsed++;
		}
		if (free) logBonus(state, 'play-discard', { card });
		else {
			const gainedHint =
				success && isFireworkCompletionCard(card.suit, card.number) && !useTile && gainHint(state);
			state.logs.push({
				...log,
				id: logId(state),
				type: 'play',
				success,
				gainedHint,
				fuseTokensUsed: state.fuseTokensUsed,
			});
		}
		if (state.fuseTokensUsed >= state.settings.maxFuseTokens)
			endGame(state, 'lost', 'fuse_limit_reached');
		else if (success && allComplete(state)) endGame(state, 'won', 'all_fireworks_completed');
		else if (useTile) emitFrames(state.effects, { t: 'reveal', cardId: card.id });
	}
	if (!free) {
		if (
			!isTerminalStatus(state.status) &&
			state.settings.endlessMode &&
			action.type === 'discard' &&
			!perfectionPossible(state)
		)
			endGame(state, 'lost', 'indispensable_card_discarded');
		emitFrames(state.effects, { t: 'draw' }, { t: 'finish' });
	}
}

const effects: ResolveStackOptions<HanabiState, Effect> = {
	getStack: state => state.effects,
	isWait: frame => frame.t === 'choose',
	pruneWait: skipImpossibleBonus,
	runAuto(state, frame) {
		switch (frame.t) {
			case 'reveal':
				revealBonus(state, state.cards[frame.cardId]);
				break;
			case 'draw': {
				if (isTerminalStatus(state.status)) break;
				const id = state.drawDeck.shift();
				if (id) currentPlayer(state).cards.push(id);
				break;
			}
			case 'finish':
				checkEnd(state);
				if (!isTerminalStatus(state.status)) {
					advancePlayer(state);
					state.turn++;
				}
				break;
		}
	},
};

export const hanabiEngine = createStackEngine<HanabiState, Effect, GameAction, GameLogEntry>({
	...effects,
	check: checkAction,
	apply: applyAction,
	deriveEvents: (before, after) => after.logs.slice(before.logs.length),
});

export class HanabiGame {
	public state: HanabiState;

	public constructor(input?: NewGameInput) {
		this.state = HanabiGame.createInitialState(input);
	}

	public static fromState(state: HanabiState): HanabiGame {
		const game = Object.create(HanabiGame.prototype) as HanabiGame;
		game.replaceState(state);
		return game;
	}

	public getSnapshot(): HanabiState {
		return deepClone(this.state);
	}

	public replaceState(state: HanabiState): void {
		this.state = HanabiGame.normalizeRestoredState(state);
		resolveStack(this.state, effects);
		checkEnd(this.state);
		if (
			!isTerminalStatus(this.state.status) &&
			!this.state.pendingBonus &&
			!canAct(this.state, currentPlayer(this.state))
		)
			advancePlayer(this.state);
	}

	public getScore(): number {
		return scoreHanabiState(this.state);
	}

	public getPerspectiveState(viewerId: PlayerId): HanabiPerspectiveState {
		const viewer = this.state.players.find(player => player.id === viewerId);
		if (!viewer) {
			throw new Error(`Unknown perspective player: ${viewerId}`);
		}

		const currentTurnPlayer = this.state.players[this.state.currentTurnPlayerIndex];
		const knownCardIds = [
			...this.state.discardPile,
			...SUITS.flatMap(suit => this.state.fireworks[suit]),
			...this.state.players.filter(player => player.id !== viewer.id).flatMap(p => p.cards),
		];
		const { knownUnavailableCounts, knownRemainingCounts } = getKnownCardCounts(
			knownCardIds.map(cardId => this.getCardOrThrow(cardId)),
			this.state.settings.multicolorShortDeck,
		);

		const fireworksHeights = SUITS.reduce(
			(acc, suit) => {
				acc[suit] = this.state.fireworks[suit].length;
				return acc;
			},
			{} as Record<Suit, number>,
		);

		return {
			viewerId,
			currentTurnPlayerId: currentTurnPlayer.id,
			players: this.state.players.map(player => ({
				id: player.id,
				name: player.name,
				isViewer: player.id === viewerId,
				isCurrentTurn: player.id === currentTurnPlayer.id,
				cards: player.cards.map(cardId => {
					const card = this.getCardOrThrow(cardId);
					const isHiddenFromViewer = player.id === viewerId;

					return {
						id: card.id,
						suit: isHiddenFromViewer ? null : card.suit,
						number: isHiddenFromViewer ? null : card.number,
						hints: deepClone(card.hints),
						isHiddenFromViewer,
					};
				}),
			})),
			hintTokens: this.state.hintTokens,
			maxHintTokens: this.state.settings.maxHintTokens,
			fuseTokensUsed: this.state.fuseTokensUsed,
			maxFuseTokens: this.state.settings.maxFuseTokens,
			drawDeckCount: this.state.drawDeck.length,
			status: this.state.status,
			lastRound: this.state.lastRound ? deepClone(this.state.lastRound) : null,
			turn: this.state.turn,
			score: this.getScore(),
			activeSuits: [...this.state.settings.activeSuits],
			logs: deepClone(this.state.logs),

			fireworksHeights,
			knownUnavailableCounts,
			knownRemainingCounts,
			bonusTileDeckCount: this.state.bonusTileDeck.length,
			pendingBonus: this.state.pendingBonus ? deepClone(this.state.pendingBonus) : null,
		};
	}

	public dispatch(action: GameAction): void {
		const result = hanabiEngine.step(this.state, action);
		if (!result.ok) throw new Error(result.error);
		this.state = result.state;
	}

	public playCard(cardId: CardId, completionBonus?: CompletionBonusChoice): void {
		this.dispatch({ type: 'play', actorId: currentPlayer(this.state).id, cardId, completionBonus });
	}

	public discardCard(cardId: CardId): void {
		this.dispatch({ type: 'discard', actorId: currentPlayer(this.state).id, cardId });
	}

	public giveColorHint(targetPlayerId: PlayerId, suit: Suit): void {
		this.dispatch({
			type: 'hint-color',
			actorId: currentPlayer(this.state).id,
			targetPlayerId,
			suit,
		});
	}

	public giveNumberHint(targetPlayerId: PlayerId, number: CardNumber): void {
		this.dispatch({
			type: 'hint-number',
			actorId: currentPlayer(this.state).id,
			targetPlayerId,
			number,
		});
	}

	public resolveFlamboyantNumberHint(targetPlayerId: PlayerId, number: CardNumber): void {
		this.dispatch({
			type: 'bonus-hint-number',
			actorId: currentPlayer(this.state).id,
			targetPlayerId,
			number,
		});
	}

	public resolveFlamboyantColorHint(targetPlayerId: PlayerId, suit: Suit): void {
		this.dispatch({
			type: 'bonus-hint-color',
			actorId: currentPlayer(this.state).id,
			targetPlayerId,
			suit,
		});
	}

	public resolveFlamboyantPlayDiscard(cardId: CardId): void {
		this.dispatch({ type: 'bonus-play-discard', actorId: currentPlayer(this.state).id, cardId });
	}

	public resolveFlamboyantShuffleDiscard(cardId: CardId): void {
		this.dispatch({ type: 'bonus-shuffle-discard', actorId: currentPlayer(this.state).id, cardId });
	}

	private static createInitialState(input: NewGameInput | undefined): HanabiState {
		const playerNames = input?.playerNames ?? ['Player 1', 'Player 2'];
		const playerIds = input?.playerIds ?? playerNames.map((_, index) => `p${index + 1}`);
		const includeMulticolor = Boolean(input?.includeMulticolor);
		const includeBlack = Boolean(input?.includeBlack);
		const includeFlamboyants = Boolean(input?.includeFlamboyants);
		const multicolorWildHints = includeMulticolor;
		const multicolorShortDeck = includeMulticolor;
		const endlessMode = input?.endlessMode ?? false;
		const maxHintTokens = input?.maxHintTokens ?? 8;
		const maxFuseTokens = endlessMode ? 1 : (input?.maxFuseTokens ?? 3);
		if (
			playerNames.length < 2 ||
			playerNames.length > 5 ||
			playerIds.length !== playerNames.length ||
			new Set(playerIds).size !== playerNames.length
		)
			throw new Error('Expected two to five distinct players');
		const startingPlayerIndex = input?.startingPlayerIndex ?? 0;
		if (!Number.isInteger(startingPlayerIndex) || !playerIds[startingPlayerIndex])
			throw new Error('Invalid starting player');
		const handSize = playerNames.length <= 3 ? 5 : 4;
		const activeSuits = getActiveSuits(includeMulticolor, includeBlack);
		const rng = createRng(input?.shuffleSeed ?? crypto.getRandomValues(new Uint32Array(1))[0]);
		const shuffledDeck =
			input?.deck ??
			shuffle(rng, HanabiGame.buildDeck(includeMulticolor, multicolorShortDeck, includeBlack));
		const bonusTileDeck = includeFlamboyants
			? (input?.bonusTiles?.slice() ?? shuffle(rng, FLAMBOYANT_BONUSES))
			: [];
		const cards: Record<CardId, Card> = {};
		const drawDeck: CardId[] = [];
		for (const [index, seed] of shuffledDeck.entries()) {
			const cardId = `c${String(index + 1).padStart(3, '0')}`;
			cards[cardId] = {
				id: cardId,
				suit: seed.suit,
				number: seed.number,
				hints: emptyHints(),
			};
			drawDeck.push(cardId);
		}

		const players: Player[] = playerNames.map((name, index) => ({
			id: playerIds[index],
			name,
			cards: [],
		}));

		for (let round = 0; round < handSize; round += 1) {
			for (const player of players) {
				const nextCardId = drawDeck.shift();
				if (!nextCardId) {
					throw new Error('Not enough cards to deal starting hands');
				}

				player.cards.push(nextCardId);
			}
		}

		return {
			players,
			rng,
			currentTurnPlayerIndex: startingPlayerIndex,
			cards,
			drawDeck,
			discardPile: [],
			fireworks: {
				R: [],
				Y: [],
				G: [],
				B: [],
				W: [],
				M: [],
				K: [],
			},
			hintTokens: maxHintTokens,
			fuseTokensUsed: 0,
			status: 'active',
			lastRound: null,
			logs: [],
			effects: [],
			turn: 1,
			nextLogId: 1,
			settings: {
				includeMulticolor,
				includeBlack,
				includeFlamboyants,
				multicolorShortDeck,
				multicolorWildHints,
				endlessMode,
				activeSuits,
				maxHintTokens,
				maxFuseTokens,
				handSize,
			},
			bonusTileDeck,
			bonusTileDiscard: [],
			pendingBonus: null,
		};
	}

	private static buildDeck(
		includeMulticolor: boolean,
		multicolorShortDeck: boolean,
		includeBlack: boolean,
	): CardSeed[] {
		const suits = getActiveSuits(includeMulticolor, includeBlack);
		const deck: CardSeed[] = [];

		for (const suit of suits) {
			for (const number of CARD_NUMBERS) {
				const copies = getCardCopies(suit, number, multicolorShortDeck);
				for (let copy = 0; copy < copies; copy += 1) {
					deck.push({ suit, number });
				}
			}
		}

		return deck;
	}

	private getCardOrThrow(cardId: CardId): Card {
		const card = this.state.cards[cardId];
		if (!card) {
			throw new Error(`Unknown card: ${cardId}`);
		}

		return card;
	}

	private static normalizeRestoredState(state: HanabiState): HanabiState {
		const cloned = deepClone(state);
		cloned.rng ??= createRng(cloned.drawDeck.join(','));
		cloned.fireworks.K ??= [];
		cloned.settings.includeBlack = Boolean(cloned.settings.includeBlack);
		cloned.settings.includeFlamboyants = Boolean(cloned.settings.includeFlamboyants);
		cloned.settings.multicolorWildHints = cloned.settings.includeMulticolor;
		if (cloned.settings.endlessMode) cloned.settings.maxFuseTokens = 1;
		cloned.settings.activeSuits = getActiveSuits(
			cloned.settings.includeMulticolor,
			cloned.settings.includeBlack,
		);
		cloned.bonusTileDeck ??= [];
		cloned.bonusTileDiscard ??= [];
		cloned.pendingBonus ??= null;
		if (cloned.pendingBonus) {
			cloned.pendingBonus.sourceCardId ??= null;
			cloned.pendingBonus.sourceSuit ??= null;
			cloned.pendingBonus.sourceNumber ??= null;
		}

		// Older snapshots saved the prompt alone. A choice always resumes with one draw and one turn end.
		cloned.effects = cloned.pendingBonus ? [{ t: 'finish' }, { t: 'draw' }, { t: 'choose' }] : [];
		if (cloned.status === 'last_round') cloned.status = 'active';
		if (isTerminalStatus(cloned.status)) cloned.turn = cloned.logs.at(-1)?.turn ?? cloned.turn;
		cloned.lastRound = null;
		return cloned;
	}
}
