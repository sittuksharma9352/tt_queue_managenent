import { useState } from 'react';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { Select } from '../../components/ui/Select';
import { PageLoader } from '../../components/ui/Spinner';
import { usePaged } from '../../hooks/usePaged';
import type { ActivityLogItem } from '../../types/api';

// Mirrors ACTIVITY_ACTIONS in server/src/models/ActivityLog.ts
const ACTIONS = [
  'USER_REGISTERED', 'QUEUE_JOINED', 'QUEUE_LEFT', 'PLAYER_REMOVED', 'PLAYER_NO_SHOW', 'PARTNER_ASSIGNED', 'PARTNER_CHANGED',
  'MATCH_CREATED', 'MATCH_CHECK_IN', 'MATCH_STARTED', 'MATCH_PAUSED', 'MATCH_RESUMED', 'MATCH_RESULT_REPORTED', 'MATCH_RESULT_REJECTED',
  'MATCH_COMPLETED', 'MATCH_CANCELLED', 'WINNER_DECLARED', 'CHAMPION_RETIRED', 'CHAMPION_LEFT', 'PLAYER_REPLACED',
  'SESSION_OPENED', 'SESSION_CLOSED', 'CONTROLLER_ASSIGNED', 'CONTROLLER_REMOVED', 'SETTINGS_UPDATED', 'USER_UPDATED',
  'PASSWORD_RESET_LINK', 'PASSWORD_RESET',
];

function tone(action: string): 'green' | 'red' | 'amber' | 'dark' | 'gray' {
  if (/CANCELLED|REMOVED|NO_SHOW|REJECTED|PAUSED|LEFT$/.test(action)) return 'red';
  if (/COMPLETED|WINNER|RETIRED/.test(action)) return 'green';
  if (/SETTINGS|USER_UPDATED|SESSION|PASSWORD/.test(action)) return 'dark';
  if (/PARTNER|REPLACED/.test(action)) return 'amber';
  return 'gray';
}

/** The log shows only what an admin usually needs; match results live on the Results page. */
const VIEWS = [
  { value: 'USER_REGISTERED,SESSION_OPENED,SESSION_CLOSED', label: 'Registrations & sessions' },
  { value: 'USER_REGISTERED', label: 'Registrations only' },
  { value: 'SESSION_OPENED,SESSION_CLOSED', label: 'Sessions opened / closed' },
  { value: 'SETTINGS_UPDATED,USER_UPDATED,PLAYER_REMOVED,CONTROLLER_ASSIGNED,CONTROLLER_REMOVED,PASSWORD_RESET_LINK,PASSWORD_RESET', label: 'Admin changes' },
];

const pretty = (a: string) => a.toLowerCase().replaceAll('_', ' ');

function Changes({ prev, next }: { prev: unknown; next: unknown }) {
  if (prev == null && next == null) return null;
  return (
    <details className="mt-1 text-xs text-gray-500">
      <summary className="cursor-pointer select-none hover:text-gray-700">Details</summary>
      <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-gray-50 p-2 text-[11px] whitespace-pre-wrap">
        {prev != null && `before: ${JSON.stringify(prev, null, 1)}\n`}
        {next != null && `after:  ${JSON.stringify(next, null, 1)}`}
      </pre>
    </details>
  );
}

export function AdminActivityPage() {
  const [action, setAction] = useState(VIEWS[0]!.value);
  const [page, setPage] = useState(1);
  const logs = usePaged<ActivityLogItem>('/admin/activity-logs', { action, page, limit: 30 });

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Select label="Show" className="w-full sm:w-72" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
            {VIEWS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
            <optgroup label="Detailed (single action)">
              {ACTIONS.filter((a) => !a.startsWith('MATCH_') && !a.startsWith('WINNER') && !a.startsWith('CHAMPION')).map((a) => (
                <option key={a} value={a}>
                  {pretty(a)}
                </option>
              ))}
            </optgroup>
          </Select>
          <button type="button" onClick={() => void logs.reload()} className="text-sm font-semibold text-brand-800 hover:underline">
            Refresh
          </button>
        </div>
      </Card>
      {logs.error && <Alert tone="error">{logs.error}</Alert>}
      {!logs.data ? (
        <PageLoader label="Loading activity…" />
      ) : logs.data.items.length === 0 ? (
        <EmptyState icon="📜" title="No activity yet" />
      ) : (
        <Card className="p-0 sm:p-0">
          <ol className={`divide-y divide-gray-100 ${logs.loading ? 'opacity-60' : ''}`}>
            {logs.data.items.map((l) => (
              <li key={l.id} className="flex gap-3 px-4 py-3">
                <time dateTime={l.timestamp} className="w-20 shrink-0 text-xs text-gray-500 tabular-nums">
                  {new Date(l.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  <br />
                  {new Date(l.timestamp).toLocaleDateString([], { day: 'numeric', month: 'short' })}
                </time>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={tone(l.action)}>{pretty(l.action)}</Badge>
                    {l.user && <span className="text-sm font-semibold text-gray-900">{l.user.name}</span>}
                  </div>
                  {l.message && <p className="mt-0.5 text-sm text-gray-700">{l.message}</p>}
                  <p className="text-xs text-gray-500">by {l.performedBy.name}</p>
                  <Changes prev={l.previousState} next={l.newState} />
                </div>
              </li>
            ))}
          </ol>
          <div className="px-4 pb-3">
            <Pagination page={logs.data.page} limit={logs.data.limit} total={logs.data.total} onPage={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}
