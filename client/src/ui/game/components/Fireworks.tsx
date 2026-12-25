import type { CSSProperties } from 'react';
import {
	getFireworkCardNumbers,
	isFireworkCardPlayed,
	type PerspectiveCountsBySuit,
	type Suit,
} from '../../../game';
import { suitColors } from '../../../utils/constants';
import { PegPips, getPegPipStates } from './PegPips';

export function Fireworks({
	testPrefix = '',
	className = 'fireworks',
	suits,
	heights,
	remainingCounts,
	unavailableCounts,
	discardCounts,
	handCounts,
	isTibiMode = false,
}: {
	testPrefix?: '' | 'tv-' | 'endgame-';
	className?: string;
	suits: readonly Suit[];
	heights: Record<Suit, number>;
	remainingCounts: PerspectiveCountsBySuit;
	unavailableCounts: PerspectiveCountsBySuit;
	discardCounts: Map<string, number>;
	/** Copies visible in other players' hands, by `suit-number`. */
	handCounts?: Map<string, number>;
	isTibiMode?: boolean;
}) {
	return (
		<section
			className={className}
			style={{ '--suit-count': String(suits.length) } as CSSProperties}
			data-testid={`${testPrefix}fireworks-grid`}
		>
			{suits.map(suit => (
				<div
					key={suit}
					className='tower'
					style={{ '--suit': suitColors[suit] } as CSSProperties}
					data-suit={suit}
					data-testid={`${testPrefix}tower-${suit}`}
				>
					<div className='tower-stack'>
						{getFireworkCardNumbers(suit).map(num => {
							const isLit = isFireworkCardPlayed(suit, num, heights[suit]);
							const remaining = remainingCounts[suit][num];
							const cardKey = `${suit}-${num}`;
							const totalCopies = remaining + unavailableCounts[suit][num];
							const discarded = discardCounts.get(cardKey) ?? 0;
							const visibleInHands = handCounts?.get(cardKey) ?? 0;
							const played = isLit ? 1 : 0;
							const pipTotal = remaining + visibleInHands + discarded + played;
							const blocked = !isLit && discarded >= totalCopies;
							const pipStates = getPegPipStates(
								isTibiMode ? 'tibi' : 'default',
								remaining,
								visibleInHands,
								discarded,
								played,
								pipTotal,
							);
							const pipAriaLabel = isTibiMode
								? `${remaining} in deck, ${visibleInHands} in visible hands, ${discarded} discarded, ${played} played`
								: `${remaining + visibleInHands} available, ${discarded + played} unavailable`;

							return (
								<div
									key={num}
									className={`peg ${isLit ? 'lit' : ''} ${blocked ? 'blocked' : ''}`}
									data-testid={`${testPrefix}peg-${suit}-${num}`}
								>
									<span className='peg-num'>{blocked ? '✕' : num}</span>
									<span className='peg-pips' aria-label={pipAriaLabel}>
										<PegPips pipStates={pipStates} />
									</span>
								</div>
							);
						})}
					</div>
				</div>
			))}
		</section>
	);
}
