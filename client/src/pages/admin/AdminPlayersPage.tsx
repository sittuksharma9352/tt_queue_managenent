import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { QueueNowCard } from '../../components/admin/QueueNowCard';
import { ResetLinkDialog } from '../../components/admin/ResetLinkDialog';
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
import { useTableState } from '../../hooks/useQueue';
import { adminApi } from '../../lib/adminApi';
import { api } from '../../lib/api';
import type { AdminPlayer } from '../../types/api';

type Pending = { player: AdminPlayer; kind: 'suspend' | 'activate' | 'controller' | 'uncontroller' | 'demote' | 'kick' };

const PENDING_TEXT: Record<Pending['kind'], (n: string) => { title: string; body: string; label: string; danger: boolean }> = {
  suspend: (n) => ({ title: `Suspend ${n}?`, body: 'They are logged out everywhere, removed from the queue or table, and cannot log in until reactivated.', label: 'Suspend', danger: true }),
  activate: (n) => ({ title: `Reactivate ${n}?`, body: 'They can log in and join the queue again.', label: 'Reactivate', danger: false }),
  controller: (n) => ({ title: `Make ${n} the match controller?`, body: 'They can confirm who won while no admin is at the table. No queue or settings rights. The role ends when they leave the queue.', label: 'Make controller', danger: false }),
  kick: (n) => ({ title: `Kick out ${n}?`, body: 'They are removed from the queue (or the table) so the game can go on. They can scan again to rejoin.', label: 'Kick out', danger: true }),
  uncontroller: (n) => ({ title: `Remove ${n} as match controller?`, body: 'They go back to being a regular player.', label: 'Remove controller', danger: false }),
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
  const [resetLink, setResetLink] = useState<{ url: string; expiresAt: string; name: string } | null>(null);
  const table = useTableState();
  const controllerId = table.data?.controller?.id;
  // Where each player is right now, from the live table: playing, or waiting with their turn number.
  const where = new Map<string, { rank: number; label: string; tone: 'green' | 'amber' }>();
  const cm = table.data?.currentMatch;
  for (const p of cm ? [...cm.teamA, ...cm.teamB] : []) if (p.id) where.set(p.id, { rank: 0, label: '🏓 Playing now', tone: 'green' });
  for (const g of table.data?.upcoming ?? [])
    for (const p of g.players)
      if (p.id && !where.has(p.id)) where.set(p.id, { rank: g.position, label: g.position === 1 ? '⏳ Next up' : `⏳ Waiting · turn ${g.position}`, tone: 'amber' });
  const rows = [...(list.data?.items ?? [])].sort((a, b) => (where.get(a.id)?.rank ?? 1e9) - (where.get(b.id)?.rank ?? 1e9));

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
    if (kind === 'kick') {
      if (await run('update', () => adminApi.removeFromQueue(player.id), `${player.name} was removed`)) {
        setPending(null);
        void table.refresh();
      }
      return;
    }
    if (kind === 'controller' || kind === 'uncontroller') {
      const ok = await run('update', () => adminApi.setController(kind === 'controller' ? player.id : null), kind === 'controller' ? `${player.name} is now the match controller` : 'Controller removed');
      if (ok) {
        setPending(null);
        void table.refresh();
      }
      return;
    }
    const body = kind === 'suspend' ? { accountStatus: 'SUSPENDED' } : kind === 'activate' ? { accountStatus: 'ACTIVE' } : { role: 'PLAYER' };
    if (await run('update', () => api.patch(`/admin/players/${player.id}`, body), 'Player updated')) setPending(null);
  };
  const text = pending ? PENDING_TEXT[pending.kind](pending.player.name) : null;

  const roleBadges = (p: AdminPlayer) => (
                        <div className="flex flex-wrap gap-1">
                          {p.role === 'ADMIN' && <Badge tone="dark">admin</Badge>}
                          {controllerId === p.id && <Badge tone="green">🎮 controller</Badge>}
                          {p.accountStatus !== 'ACTIVE' && <Badge tone="red">suspended</Badge>}
                          {p.role !== 'ADMIN' && controllerId !== p.id && p.accountStatus === 'ACTIVE' && <span className="text-xs text-gray-400">player</span>}
                        </div>
  );
  const rightNow = (p: AdminPlayer) => (
    <>
                        {where.get(p.id) ? (
                          <Badge tone={where.get(p.id)!.tone}>{where.get(p.id)!.label}</Badge>
                        ) : p.queue ? (
                          <Badge tone="amber">⏳ In the queue</Badge>
                        ) : (
                          <span className="text-xs text-gray-400">Not in queue</span>
                        )}
    </>
  );
  const actions = (p: AdminPlayer, self: boolean) => (
    <>
                          {!p.queue && p.accountStatus === 'ACTIVE' && (
                            <Button size="sm" variant="secondary" loading={busy === `add-${p.id}`} onClick={() => void run(`add-${p.id}`, () => adminApi.addToQueue(p.id), `${p.name} added to the queue`)}>
                              Add to queue
                            </Button>
                          )}
                          {p.queue && (
                            <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setPending({ player: p, kind: 'kick' })}>
                              Kick out
                            </Button>
                          )}
                          {!self && (
                            <>
                              {p.role === 'ADMIN' ? (
                                <Button size="sm" variant="ghost" onClick={() => setPending({ player: p, kind: 'demote' })}>
                                  Remove admin
                                </Button>
                              ) : controllerId === p.id ? (
                                <Button size="sm" variant="ghost" onClick={() => setPending({ player: p, kind: 'uncontroller' })}>
                                  Remove controller
                                </Button>
                              ) : p.queue && p.accountStatus === 'ACTIVE' ? (
                                <Button size="sm" variant="ghost" onClick={() => setPending({ player: p, kind: 'controller' })}>
                                  Make controller
                                </Button>
                              ) : null}
                              <Button
                                size="sm"
                                variant="ghost"
                                className={p.accountStatus === 'ACTIVE' ? 'text-red-700 hover:bg-red-50' : ''}
                                onClick={() => setPending({ player: p, kind: p.accountStatus === 'ACTIVE' ? 'suspend' : 'activate' })}
                              >
                                {p.accountStatus === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={busy === `reset-${p.id}`}
                                onClick={() => void run(`reset-${p.id}`, async () => setResetLink(await adminApi.resetLink(p.id)))}
                              >
                                Reset password
                              </Button>
                            </>
                          )}
    </>
  );


  return (
    <div className="space-y-4">
      <QueueNowCard state={table.data ?? null} />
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
              placeholder="Name, phone or email"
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
          {/* Phones: one card per player, everything visible without sideways scrolling. */}
          <ul className={`divide-y divide-gray-100 md:hidden ${list.loading ? 'opacity-60' : ''}`}>
            {rows.map((p) => {
              const self = p.id === user?.id;
              return (
                <li key={p.id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link to={`/players/${p.id}`} className="font-semibold text-gray-900 hover:underline">
                        {p.name}
                      </Link>
                      {self && <span className="ml-1 text-xs text-brand-700">(you)</span>}
                      <div className="truncate text-xs text-gray-500">{p.email ?? p.phone}</div>
                    </div>
                    <span className="shrink-0 text-sm text-gray-700 tabular-nums">
                      🏆 {p.totalWins} / {p.totalMatches}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {rightNow(p)}
                    {roleBadges(p)}
                  </div>
                  <div className="-mx-2 flex flex-wrap gap-1">{actions(p, self)}</div>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[880px] text-sm">
              <thead className="bg-gray-50 text-left text-xs whitespace-nowrap text-gray-500 uppercase">
                <tr>
                  <th className="px-4 py-2 font-semibold">Player</th>
                  <th className="px-4 py-2 font-semibold">Role</th>
                  <th className="px-4 py-2 font-semibold">Right now</th>
                  <th className="px-4 py-2 text-right font-semibold">W / P</th>
                  <th className="px-4 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className={list.loading ? 'opacity-60' : ''}>
                {rows.map((p) => {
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
                          {p.email ?? p.phone}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {roleBadges(p)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {rightNow(p)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                        {p.totalWins} / {p.totalMatches}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          {actions(p, self)}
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
      <ResetLinkDialog link={resetLink} onClose={() => setResetLink(null)} />
    </div>
  );
}
