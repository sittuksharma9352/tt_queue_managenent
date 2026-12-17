import { Link } from 'react-router';
import { ordinal } from '../../lib/format';
import type { MyStatus } from '../../types/api';
import { Card } from '../ui/Card';
import { PlayerChip } from '../ui/PlayerChip';
import { MatchPanel } from './MatchPanel';

interface Props {
  me: MyStatus;
  user: { id: string; name: string };
  onChanged: () => void;
}

/** The big, glanceable answer to "where am I, who is my partner, who do I play?". */
export function StatusHero({ me, user, onChanged }: Props) {
  if (me.status === 'NOT_IN_QUEUE') {
    return (
      <Card className="bg-gradient-to-br from-brand-900 to-brand-800 text-white ring-0">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-accent-200">You're not in the queue</p>
            <h1 className="mt-1 text-2xl font-extrabold">Want to play? 🏓</h1>
            <p className="mt-1 max-w-md text-sm text-white/80">
              Scan the QR code at the table. You'll be added to the queue automatically and get a partner.
            </p>
          </div>
          <Link to="/scan" className="rounded-xl bg-accent-300 px-5 py-3 text-sm font-bold text-brand-950 hover:bg-accent-200">
            📷 Scan QR code
          </Link>
        </div>
      </Card>
    );
  }

  if (me.match) {
    return (
      <Card title="Your match">
        <MatchPanel match={me.match} me={user} onChanged={onChanged} />
      </Card>
    );
  }

  if (me.status === 'ON_TABLE' && me.isChampion) {
    return (
      <Card className="bg-gradient-to-br from-brand-900 to-brand-800 text-white ring-0">
        <p className="text-sm font-medium text-accent-200">👑 You're holding the table</p>
        <h1 className="mt-1 text-3xl font-extrabold">Winning streak: {me.championStreak}</h1>
        <p className="mt-2 text-sm text-white/80">
          {me.partner ? `With ${me.partner.name}. ` : 'Your partner left – the next available player joins you. '}
          Waiting for the next challengers to arrive.
        </p>
      </Card>
    );
  }

  // WAITING
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <div className="grid sm:grid-cols-[auto_1fr]">
        <div className="flex flex-col items-center justify-center bg-brand-900 px-8 py-6 text-white">
          <span className="text-xs font-semibold tracking-wider text-accent-200 uppercase">Your position</span>
          <span className="text-6xl leading-none font-black tabular-nums" aria-label={`Position ${me.position ?? '-'}`}>
            {me.position ?? '–'}
          </span>
          <span className="mt-1 text-xs text-white/70">Queue #{me.queueNumber}</span>
        </div>
        <div className="space-y-4 p-5">
          <div>
            <p className="text-sm text-gray-500">
              {me.groupsAhead === 0
                ? "You're next! You'll play as soon as the table is free."
                : `${me.groupsAhead} ${me.groupsAhead === 1 ? 'team' : 'teams'} ahead of you · you're ${ordinal(me.position ?? 0)} in line`}
            </p>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">Your partner</p>
            {me.partner ? (
              <PlayerChip player={me.partner} size="lg" />
            ) : (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
                Waiting for a partner – the next player who joins will be paired with you.
              </p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
