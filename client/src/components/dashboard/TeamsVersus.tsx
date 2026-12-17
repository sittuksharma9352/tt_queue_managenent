import type { PlayerRef } from '../../types/api';
import { PlayerChip } from '../ui/PlayerChip';

interface Props {
  left: PlayerRef[];
  right: PlayerRef[];
  leftLabel?: string;
  rightLabel?: string;
  youId?: string;
  highlightLeft?: boolean;
}

/** "Your team vs opponents" block – the most important information on the screen. */
export function TeamsVersus({ left, right, leftLabel = 'Team A', rightLabel = 'Team B', youId, highlightLeft }: Props) {
  const side = (players: PlayerRef[], label: string, highlight?: boolean) => (
    <div className={`flex-1 rounded-xl p-3 ${highlight ? 'bg-accent-100 ring-2 ring-accent-300' : 'bg-gray-50 ring-1 ring-gray-200'}`}>
      <p className="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">{label}</p>
      <ul className="space-y-2">
        {players.map((p) => (
          <li key={p.id ?? p.name}>
            <PlayerChip player={p} you={!!youId && p.id === youId} />
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
      {side(left, leftLabel, highlightLeft)}
      <span className="self-center rounded-full bg-brand-900 px-3 py-1 text-xs font-black text-accent-300">VS</span>
      {side(right, rightLabel)}
    </div>
  );
}
