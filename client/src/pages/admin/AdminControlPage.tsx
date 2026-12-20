import { useState } from 'react';
import { ControllerCard } from '../../components/admin/ControllerCard';
import { JoinQrCard } from '../../components/admin/JoinQrCard';
import { MatchControls } from '../../components/admin/MatchControls';
import { QueueManager } from '../../components/admin/QueueManager';
import { LiveMatchCard } from '../../components/queue/LiveMatchCard';
import { RecentResults } from '../../components/queue/RecentResults';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PageLoader } from '../../components/ui/Spinner';
import { useAuth } from '../../context/AuthContext';
import { useAction } from '../../hooks/useAction';
import { useTableState } from '../../hooks/useQueue';
import { adminApi } from '../../lib/adminApi';
import { timeAgo } from '../../lib/format';

export function AdminControlPage() {
  const { user } = useAuth();
  const table = useTableState();
  const refresh = () => void table.refresh();
  const { busy, run } = useAction(refresh);
  const [closing, setClosing] = useState(false);

  if (table.loading && !table.data) return <PageLoader label="Loading the table…" />;
  if (!table.data) {
    return <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={refresh}>Retry</Button>}>{table.error}</Alert>;
  }
  const s = table.data;
  const needsAttention = s.currentMatch && ['PAUSED', 'DISPUTED'].includes(s.currentMatch.status);

  return (
    <div className="space-y-5">
      {needsAttention && <Alert tone="warning">⚠️ The current match needs an admin decision.</Alert>}
      {table.error && <Alert tone="warning">Live data could not be refreshed. Showing the last known state.</Alert>}
      <div className="flex justify-end">
        <a href="/display" target="_blank" rel="noreferrer" className="rounded-xl bg-brand-900 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">
          📺 Open TV board (with result buttons)
        </a>
      </div>

      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-5">
          <LiveMatchCard state={s} youId={user!.id}>
            <MatchControls state={s} onChanged={refresh} />
          </LiveMatchCard>
          <QueueManager state={s} onChanged={refresh} />
          <RecentResults results={s.recentResults} />
        </div>
        <div className="space-y-5">
          <JoinQrCard />
          <ControllerCard state={s} onChanged={refresh} />
          <Card title="Session">
            <p className="text-sm text-gray-600">
              {s.session ? `Open since ${new Date(s.session.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (${timeAgo(s.session.openedAt)})` : 'No open session. One starts when the first player joins.'}
            </p>
            {s.session && (
              <Button className="mt-3" variant="danger" size="sm" onClick={() => setClosing(true)} loading={busy === 'close'}>
                Close session now
              </Button>
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={closing}
        title="Close the session?"
        tone="danger"
        confirmLabel="Close session"
        loading={busy === 'close'}
        onCancel={() => setClosing(false)}
        onConfirm={async () => {
          if (await run('close', () => adminApi.closeSession(), 'Session closed')) setClosing(false);
        }}
      >
        The queue is cleared, any unfinished match is cancelled and champions lose their streak. This also happens automatically at the daily reset time.
      </ConfirmDialog>
    </div>
  );
}
