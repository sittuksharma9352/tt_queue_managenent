import { QuitButton } from '../components/dashboard/QuitButton';
import { StatsRow } from '../components/dashboard/StatsRow';
import { StatusHero } from '../components/dashboard/StatusHero';
import { TableSnapshot } from '../components/dashboard/TableSnapshot';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { PageLoader } from '../components/ui/Spinner';
import { useAuth } from '../context/AuthContext';
import { useMyStatus, useTableState } from '../hooks/useQueue';

export function DashboardPage() {
  const { user } = useAuth();
  const my = useMyStatus();
  const table = useTableState();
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
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-sm text-gray-500">Hi {user?.name.split(' ')[0]} 👋</p>
          <h1 className="text-2xl font-extrabold text-gray-900">Dashboard</h1>
        </div>
        <QuitButton me={me} onChanged={refreshAll} />
      </div>

      {(my.error || table.error) && <Alert tone="warning">Live data could not be refreshed. Showing the last known state.</Alert>}

      <StatusHero me={me} user={{ id: user!.id, name: user!.name }} onChanged={refreshAll} />

      {table.data ? <TableSnapshot state={table.data} youId={user!.id} /> : table.loading ? <PageLoader label="Loading the table…" /> : null}

      <section aria-label="Your statistics">
        <h2 className="mb-2 text-sm font-semibold tracking-wide text-gray-500 uppercase">Your stats</h2>
        <StatsRow stats={me.stats} />
      </section>
    </div>
  );
}
