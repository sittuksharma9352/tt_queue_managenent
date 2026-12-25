import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { JoinQrCard } from '../components/admin/JoinQrCard';
import { ControllerPanel } from '../components/dashboard/ControllerPanel';
import { NowPlaying } from '../components/dashboard/NowPlaying';
import { QuitButton } from '../components/dashboard/QuitButton';
import { StatsRow } from '../components/dashboard/StatsRow';
import { StatusHero } from '../components/dashboard/StatusHero';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { PageLoader } from '../components/ui/Spinner';
import { useAuth } from '../context/AuthContext';
import { useMyStatus, useTableState } from '../hooks/useQueue';
import { useTurnAlert } from '../hooks/useTurnAlert';

/** The app opens on the TV screen once for someone who is already in the queue; after that Home stays Home. */
let openedFor: string | null = null;

export function DashboardPage() {
  const { user } = useAuth();
  const my = useMyStatus();
  const table = useTableState();
  useTurnAlert(my.data ?? null);
  const navigate = useNavigate();
  const userId = user!.id;
  const stage = !my.data ? null : my.data.status === 'NOT_IN_QUEUE' ? 'out' : my.data.match ? 'match' : 'waiting';
  const before = useRef<string | null>(null);
  useEffect(() => {
    if (!stage) return;
    const was = before.current;
    before.current = stage;
    const opened = openedFor !== userId;
    openedFor = userId;
    // TV is the default screen: on opening the app, on joining, and when the match begins.
    const joined = was === 'out' && stage !== 'out';
    const called = was === 'waiting' && stage === 'match';
    if ((opened && stage !== 'out') || joined || called) navigate('/tv');
  }, [stage, navigate, userId]);
  const refreshAll = () => {
    void my.refresh();
    void table.refresh();
  };

  if (my.loading && !my.data) return <PageLoader label="Loading your status…" />;
  if (my.error && !my.data) {
    return (
      <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={refreshAll}>Retry</Button>}>
        {my.error}
      </Alert>
    );
  }
  const me = my.data!;

  return (
    <div className="space-y-5">
      <p className="text-lg font-bold text-gray-900">Hi {user?.name.split(' ')[0]} 👋</p>

      {(my.error || table.error) && <Alert tone="warning">Live data could not be refreshed. Showing the last known state.</Alert>}

      {'isController' in me && me.isController && table.data && <ControllerPanel state={table.data} onChanged={refreshAll} />}
      {'isController' in me && me.isController && <JoinQrCard forController />}

      <StatusHero me={me} user={{ id: user!.id, name: user!.name }} onChanged={refreshAll} />
      <QuitButton me={me} onChanged={refreshAll} />

      {/* Players in the match already see it above; everyone else sees who is playing. */}
      {table.data && !('match' in me && me.match) && <NowPlaying state={table.data} />}

      <section aria-label="Your statistics">
        <h2 className="mb-2 text-sm font-semibold tracking-wide text-gray-500 uppercase">My matches</h2>
        <StatsRow stats={me.stats} />
      </section>
    </div>
  );
}
