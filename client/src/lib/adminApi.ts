import { api } from './api';
import type { TableState } from '../types/api';

/**
 * Admin match / queue actions. Every action sends the version the admin was looking at, so a
 * concurrent change by a player or another admin is rejected (409 STALE_UPDATE) instead of being
 * silently overwritten.
 */
export const adminApi = {
  startMatch: (id: string, version?: number) => post(`/admin/matches/${id}/start`, { version }),
  declareWinner: (id: string, body: { winnerSide: 'A' | 'B'; scores: { teamA: number; teamB: number } | null; version?: number }) =>
    post(`/admin/matches/${id}/declare-winner`, body),
  confirmResult: (id: string, version?: number) => post(`/admin/matches/${id}/confirm-result`, { version }),
  rejectResult: (id: string, version?: number) => post(`/admin/matches/${id}/reject-result`, { version }),
  cancelMatch: (id: string, reason: string, version?: number) => post(`/admin/matches/${id}/cancel`, { reason, version }),
  forfeit: (id: string, version?: number) => post(`/admin/matches/${id}/forfeit`, { version }),
  replacePlayer: (id: string, outUserId: string, inUserId: string, version?: number) =>
    post(`/admin/matches/${id}/replace-player`, { outUserId, inUserId, version }),
  addToQueue: (userId: string) => api.post<{ outcome: string; state: TableState }>('/admin/queue/add', { userId }).then((r) => r.data),
  removeFromQueue: (userId: string) => api.post<{ state: TableState }>('/admin/queue/remove', { userId }).then((r) => r.data.state),
  reassign: (userA: string, userB: string) => post('/admin/queue/reassign', { userA, userB }),
  setController: (userId: string | null) => post('/admin/controller', { userId }),
  resetLink: (userId: string) => api.post<{ url: string; expiresAt: string; name: string }>(`/admin/players/${userId}/reset-link`).then((r) => r.data),
  closeSession: () => api.post<{ closed: boolean; state: TableState }>('/admin/session/close').then((r) => r.data),
};

/** Result decisions open to admins and the match controller (never queue changes). */
export const controlApi = {
  kick: (userId: string) => post('/control/kick', { userId }),
  setController: (userId: string) => post('/control/controller', { userId }),
  startMatch: (id: string, version?: number) => post(`/control/matches/${id}/start`, { version }),
  confirmResult: (id: string, version?: number) => post(`/control/matches/${id}/confirm-result`, { version }),
  rejectResult: (id: string, version?: number) => post(`/control/matches/${id}/reject-result`, { version }),
  declareWinner: (id: string, winnerSide: 'A' | 'B', version?: number) =>
    post(`/control/matches/${id}/declare-winner`, { winnerSide, scores: null, version }),
};

async function post(path: string, body: unknown): Promise<TableState> {
  return (await api.post<TableState>(path, body)).data;
}
