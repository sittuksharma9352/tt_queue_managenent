import { initials } from '../../lib/format';
import type { PlayerRef } from '../../types/api';

export function Avatar({ name, size = 'md', highlight }: { name: string; size?: 'sm' | 'md' | 'lg'; highlight?: boolean }) {
  const dims = { sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-14 text-lg' }[size];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold ${dims} ${highlight ? 'bg-accent-300 text-brand-950' : 'bg-brand-800 text-white'}`}
    >
      {initials(name)}
    </span>
  );
}

export function PlayerChip({ player, you, size = 'md' }: { player: PlayerRef; you?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Avatar name={player.name} size={size} highlight={you} />
      <span className={`truncate font-semibold ${size === 'lg' ? 'text-lg' : ''}`}>
        {player.name}
        {you && <span className="ml-1 text-xs font-medium text-brand-700">(you)</span>}
      </span>
    </span>
  );
}
