import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { Select } from '../../components/ui/Select';
import { PageLoader } from '../../components/ui/Spinner';
import { useAuth } from '../../context/AuthContext';
import { useAction } from '../../hooks/useAction';
import { usePaged } from '../../hooks/usePaged';
import { adminApi } from '../../lib/adminApi';
import { api } from '../../lib/api';
import type { AdminPlayer } from '../../types/api';

type Pending = { player: AdminPlayer; kind: 'suspend' | 'activate' | 'promote' | 'demote' };

const PENDING_TEXT: Record<Pending['kind'], (n: string) => { title: string; body: string; label: string; danger: boolean }> = {
  suspend: (n) => ({ title: `Suspend ${n}?`, body: 'They are logged out everywhere, removed from the queue or table, and cannot log in until reactivated.', label: 'Suspend', danger: true }),
  activate: (n) => ({ title: `Reactivate ${n}?`, body: 'They can log in and join the queue again.', label: 'Reactivate', danger: false }),
  promote: (n) => ({ title: `Make ${n} an admin?`, body: 'Admins can control matches, the queue, settings and other players.', label: 'Make admin', danger: true }),
  demote: (n) => ({ title: `Remove admin rights from ${n}?`, body: 'They become a regular player.', label: 'Remove admin', danger: false }),
};

export function AdminPlayersPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const list = usePaged<AdminPlayer>('/admin/players', { search: term, status, role, page, limit: 20 });
  const { busy, run } = useAction(() => void list.reload());
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const apply = async () => {
    if (!pending) return;
    const { player, kind } = pending;
    const body = kind === 'suspend' ? { accountStatus: 'SUSPENDED' } : kind === 'activate' ? { accountStatus: 'ACTIVE' } : { role: kind === 'promote' ? 'ADMIN' : 'PLAYER' };
    if (await run('update', () => api.patch(`/admin/players/${player.id}`, body), 'Player updated')) setPending(null);
  };
  const text = pending ? PENDING_TEXT[pending.kind](pending.player.name) : null;

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <div>
            <label htmlFor="player-search" className="mb-1 block text-sm font-medium text-gray-700">
              Search
            </label>
            <input
              id="player-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name or email"
              className="h-11 w-full rounded-xl border border-gray-300 px-3 text-base outline-none focus:border-brand-700 focus:ring-2 focus:ring-accent-200 sm:text-sm"
            />
          </div>
          <Select label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </Select>
          <Select label="Role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="PLAYER">Players</option>
            <option value="ADMIN">Admins</option>
          </Select>
        </div>
      </Card>

      {list.error && <Alert tone="error">{list.error}</Alert>}
      {!list.data ? (
        <PageLoader label="Loading players…" />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon="🔍" title="No players found" />
      ) : (
        <Card className="overflow-hidden p-0 sm:p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead className="bg-gray-50 text-left text-xs whitespace-nowrap text-gray-500 uppercase">
                <tr>
                  <th className="px-4 py-2 font-semibold">Player</th>
                  <th className="px-4 py-2 font-semibold">Status</th>
                  <th className="px-4 py-2 font-semibold">Queue</th>
                  <th className="px-4 py-2 text-right font-semibold">W / P</th>
                  <th className="px-4 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className={list.loading ? 'opacity-60' : ''}>
                {list.data.items.map((p) => {
                  const self = p.id === user?.id;
                  return (
                    <tr key={p.id} className="border-t border-gray-100 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/players/${p.id}`} className="font-semibold text-gray-900 hover:underline">
                          {p.name}
                        </Link>
                        {self && <span className="ml-1 text-xs text-brand-700">(you)</span>}
                        <div className="text-xs text-gray-500">
                          {p.employeeId ? `${p.employeeId} · ` : ''}
                          {p.email}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {p.role === 'ADMIN' && <Badge tone="dark">admin</Badge>}
                          <Badge tone={p.accountStatus === 'ACTIVE' ? 'green' : 'red'}>{p.accountStatus.toLowerCase()}</Badge>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-gray-600">{p.queue ? `${p.queue.status.toLowerCase().replace('_', ' ')} · #${p.queue.queueNumber}` : '—'}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                        {p.totalWins} / {p.totalMatches}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          {!p.queue && p.accountStatus === 'ACTIVE' && (
                            <Button size="sm" variant="secondary" loading={busy === `add-${p.id}`} onClick={() => void run(`add-${p.id}`, () => adminApi.addToQueue(p.id), `${p.name} added to the queue`)}>
                              Add to queue
                            </Button>
                          )}
                          {!self && (
                            <>
                              <Button size="sm" variant="ghost" onClick={() => setPending({ player: p, kind: p.role === 'ADMIN' ? 'demote' : 'promote' })}>
                                {p.role === 'ADMIN' ? 'Remove admin' : 'Make admin'}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className={p.accountStatus === 'ACTIVE' ? 'text-red-700 hover:bg-red-50' : ''}
                                onClick={() => setPending({ player: p, kind: p.accountStatus === 'ACTIVE' ? 'suspend' : 'activate' })}
                              >
                                {p.accountStatus === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 pb-3">
            <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onPage={setPage} />
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={pending !== null}
        title={text?.title ?? ''}
        tone={text?.danger ? 'danger' : 'primary'}
        confirmLabel={text?.label}
        loading={busy === 'update'}
        onCancel={() => setPending(null)}
        onConfirm={() => void apply()}
      >
        {text?.body}
      </ConfirmDialog>
    </div>
  );
}
