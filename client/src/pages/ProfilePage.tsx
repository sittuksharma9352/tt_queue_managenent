import { Link, useParams } from 'react-router';
import { MatchRow } from '../components/history/MatchRow';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Avatar } from '../components/ui/PlayerChip';
import { PageLoader } from '../components/ui/Spinner';
import { useAuth } from '../context/AuthContext';
import { useLiveResource } from '../hooks/useLiveResource';
import { api } from '../lib/api';
import type { LeaderboardRow, PlayerProfile } from '../types/api';

const RESULT_EVENTS = ['match:completed'] as const;

function Leaderboard({ youId, highlightId }: { youId: string; highlightId: string }) {
  const board = useLiveResource(async () => (await api.get<{ items: LeaderboardRow[] }>('/players/leaderboard')).data.items, RESULT_EVENTS);
  return (
    <Card title="Leaderboard">
      {!board.data ? (
        board.error ? <p className="text-sm text-red-700">{board.error}</p> : <PageLoader label="Loading…" />
      ) : board.data.length === 0 ? (
        <EmptyState icon="🏆" title="No results yet" />
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="py-1 font-medium">#</th>
              <th className="py-1 font-medium">Player</th>
              <th className="py-1 text-right font-medium">W</th>
              <th className="hidden py-1 text-right font-medium sm:table-cell">Played</th>
              <th className="py-1 text-right font-medium">Win %</th>
            </tr>
          </thead>
          <tbody>
            {board.data.map((r) => (
              <tr key={r.id} className={`border-t border-gray-100 ${r.id === highlightId ? 'bg-accent-100' : ''}`}>
                <td className="py-2 font-bold text-gray-500">{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</td>
                <td className="truncate py-2 font-semibold">
                  <Link to={r.id === youId ? '/profile' : `/players/${r.id}`} className="hover:underline">
                    {r.name}
                    {r.id === youId && <span className="ml-1 text-xs font-medium text-brand-700">(you)</span>}
                  </Link>
                </td>
                <td className="py-2 text-right font-bold tabular-nums">{r.wins}</td>
                <td className="hidden py-2 text-right tabular-nums sm:table-cell">{r.matches}</td>
                <td className="py-2 text-right tabular-nums">{r.winRate}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/** /profile (yourself) and /players/:id (anyone – only public stats are shown). */
export function ProfilePage() {
  const { id } = useParams();
  return <ProfileView key={id ?? 'me'} id={id} />;
}

function ProfileView({ id }: { id?: string }) {
  const { user, logout } = useAuth();
  const targetId = id ?? 'me';
  const isMe = !id || id === user?.id;
  const profile = useLiveResource(async () => (await api.get<PlayerProfile>(`/players/${targetId}`)).data, RESULT_EVENTS);

  if (profile.loading && !profile.data) return <PageLoader label="Loading profile…" />;
  if (!profile.data) {
    return (
      <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={() => void profile.refresh()}>Retry</Button>}>
        {profile.error}
      </Alert>
    );
  }
  const { player, recentMatches } = profile.data;
  const stats = [
    { label: 'Matches', value: player.totalMatches },
    { label: 'Wins', value: player.totalWins },
    { label: 'Losses', value: player.losses },
    { label: 'Win rate', value: `${player.winRate}%` },
    { label: 'Current streak', value: player.currentStreak },
    { label: 'Best streak', value: player.bestStreak },
  ];

  return (
    <div className="space-y-5">
      <Card className="bg-gradient-to-br from-brand-900 to-brand-800 text-white ring-0">
        <div className="flex items-center gap-4">
          <Avatar name={player.name} size="lg" highlight />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-extrabold">{player.name}</h1>
            <p className="text-sm text-white/75">
              {isMe && user ? (user.email ?? user.phone) : 'Player'} · member since {new Date(player.memberSince).toLocaleDateString([], { month: 'short', year: 'numeric' })}
            </p>
          </div>
        </div>
      </Card>

      <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl bg-white p-3 text-center ring-1 ring-gray-200">
            <dt className="text-xs text-gray-500">{s.label}</dt>
            <dd className="text-xl font-bold text-brand-900 tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-wide text-gray-500 uppercase">Recent matches</h2>
            {isMe && (
              <Link to="/history" className="text-sm font-semibold text-brand-800 hover:underline">
                See all
              </Link>
            )}
          </div>
          {recentMatches.length === 0 ? (
            <Card>
              <EmptyState icon="📋" title="No matches yet" />
            </Card>
          ) : (
            <ul className="space-y-2">
              {recentMatches.map((m) => (
                <MatchRow key={m.id} match={m} youId={user?.id} perspectiveId={player.id} />
              ))}
            </ul>
          )}
        </section>
        <Leaderboard youId={user!.id} highlightId={player.id} />
      </div>

      {isMe && (
        <div className="flex justify-center pt-2 sm:hidden">
          <Button variant="ghost" className="text-red-700" onClick={() => void logout()}>
            Log out
          </Button>
        </div>
      )}
    </div>
  );
}
