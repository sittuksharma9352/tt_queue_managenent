import { Link } from 'react-router';
import { ordinal, teamNames } from '../../lib/format';
import type { MyStatus } from '../../types/api';
import { Card } from '../ui/Card';
import { MatchPanel } from './MatchPanel';
import { WaitCountdown } from './WaitCountdown';
import { AlertMeButton } from './AlertMeButton';
import { PartnerSwitch } from './PartnerSwitch';
import { AdminJoinButton } from './AdminJoinButton';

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
          <Link to="/scan" className="w-full rounded-xl bg-accent-300 px-5 py-4 text-center text-lg font-bold text-brand-950 hover:bg-accent-200 sm:w-auto">
            📷 Scan QR code
          </Link>
        </div>
        <AdminJoinButton onJoined={onChanged} className="mt-3" />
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
  const after = me.turnAfter;
  const afterText =
    !after || after.kind === 'NOBODY'
      ? "You're next – you'll play as soon as the table is free."
      : after.kind === 'CURRENT_MATCH'
        ? "You're next – right after the match on the table now."
        : null;
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <div>
        {/* Turn number and partner side by side: the two things a waiting player checks most. */}
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-stretch gap-3 bg-brand-900 p-3 text-white">
          <div className="flex min-w-0 flex-col items-center justify-center">
            <span className="text-xs font-semibold tracking-wider text-accent-200 uppercase">Your turn</span>
            <span className="text-6xl leading-none font-black tabular-nums" aria-label={`Position ${me.position ?? '-'}`}>
              {me.position ?? '–'}
            </span>
            <span className="mt-1 text-xs text-white/70">{me.position ? `${ordinal(me.position)} in line` : ''}</span>
          </div>
          {me.partner ? (
            <div className="flex min-w-0 flex-col items-center justify-center rounded-2xl bg-accent-300 px-2 py-3 text-center text-brand-950 ring-4 ring-accent-200/40">
              <span className="text-xs font-bold tracking-wider uppercase">🤝 Partner</span>
              <span className="mt-1 w-full text-xl leading-tight font-black [overflow-wrap:anywhere]">{me.partner.name}</span>
            </div>
          ) : (
            <div className="flex min-w-0 flex-col items-center justify-center rounded-2xl bg-amber-300 px-2 py-3 text-center text-amber-950">
              <span className="text-xs font-bold tracking-wider uppercase">Your partner</span>
              <span className="mt-1 text-base leading-tight font-black">Waiting for one…</span>
              <span className="mt-1 text-xs">
                {me.partnerSwitch?.seeking ? 'We are asking the players behind you. You keep your turn.' : 'The next player who joins'}
              </span>
            </div>
          )}
        </div>
        <div className="space-y-4 p-5">
          {me.partnerSwitch && me.position && <PartnerSwitch data={me.partnerSwitch} myTurn={me.position} onChanged={onChanged} />}
          <div>
            <p className="text-xs font-semibold tracking-wide text-gray-500 uppercase">You play after</p>
            {afterText ? (
              <p className="mt-1 text-lg font-bold text-gray-900">{afterText}</p>
            ) : (
              <p className="mt-1 text-lg font-bold text-gray-900">{teamNames(after!.players)}</p>
            )}
          </div>
          <WaitCountdown startAt={me.estimatedStartAt} averageMatchSeconds={me.averageMatchSeconds} />
          <AlertMeButton />
        </div>
      </div>
    </Card>
  );
}
