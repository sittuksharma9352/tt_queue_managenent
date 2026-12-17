import { LiveMatchCard } from '../components/queue/LiveMatchCard';
import { QueueList } from '../components/queue/QueueList';
import { RecentResults } from '../components/queue/RecentResults';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { PageLoader } from '../components/ui/Spinner';
import { useAuth } from '../context/AuthContext';
import { useTableState } from '../hooks/useQueue';

export function QueuePage() {
  const { user } = useAuth();
  const table = useTableState();

  if (table.loading && !table.data) return <PageLoader label="Loading the table…" />;
  if (!table.data) {
    return (
      <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={() => void table.refresh()}>Retry</Button>}>
        {table.error}
      </Alert>
    );
  }
  const s = table.data;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-gray-900">Live table</h1>
        <p className="text-sm text-gray-500">
          {s.settings.allowSingles ? 'Doubles first, singles when fewer players are waiting.' : 'Doubles only.'} Winners stay on
          {s.settings.winnerStreakLimit ? ` (max ${s.settings.winnerStreakLimit} wins in a row).` : '.'}
        </p>
      </div>
      {table.error && <Alert tone="warning">Live data could not be refreshed. Showing the last known state.</Alert>}
      <LiveMatchCard state={s} youId={user!.id} />
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <QueueList groups={s.upcoming} waitingCount={s.waitingCount} youId={user!.id} />
        <RecentResults results={s.recentResults} />
      </div>
    </div>
  );
}
