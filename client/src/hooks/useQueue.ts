import { api } from '../lib/api';
import type { MyStatus, TableState } from '../types/api';
import { useLiveResource } from './useLiveResource';

export function useMyStatus() {
  return useLiveResource(async () => (await api.get<{ me: MyStatus }>('/queue/me')).data.me);
}

export function useTableState() {
  return useLiveResource(async () => (await api.get<TableState>('/queue/state')).data);
}
