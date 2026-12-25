/** Shapes returned by the TT Arena API (kept in sync with server/src/services/*). */

export type Role = 'PLAYER' | 'ADMIN';
export type Side = 'A' | 'B';
export type MatchType = 'SINGLES' | 'DOUBLES';
export type MatchStatus = 'READY' | 'IN_PROGRESS' | 'PAUSED' | 'RESULT_PENDING' | 'DISPUTED' | 'COMPLETED' | 'CANCELLED';
export type EntryStatus = 'WAITING' | 'CALLED' | 'ON_TABLE' | 'LEFT' | 'LOST' | 'RETIRED' | 'NO_SHOW' | 'REMOVED' | 'EXPIRED';

export interface User {
  id: string;
  name: string;
  /** Only older accounts have one; it is no longer asked at registration. */
  employeeId: string | null;
  email: string | null;
  phone: string | null;
  role: Role;
  accountStatus: 'ACTIVE' | 'SUSPENDED';
  totalWins: number;
  totalMatches: number;
  currentStreak: number;
  bestStreak: number;
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

export interface PlayerRef {
  id?: string;
  name: string;
}

export interface Scores {
  teamA: number;
  teamB: number;
}

export interface Stats {
  totalWins: number;
  totalMatches: number;
  currentStreak: number;
  bestStreak: number;
}

export interface MyMatch {
  id: string;
  version: number;
  matchNumber: number;
  matchType: MatchType;
  status: MatchStatus;
  mySide: Side;
  isChampionSide: boolean;
  teammates: PlayerRef[];
  opponents: PlayerRef[];
  checkedIn: boolean;
  checkInDeadline: string | null;
  startedAt: string | null;
  resultReport: { winnerSide: Side; scores: Scores | null; reportedBySide: Side | null } | null;
}

export interface SwitchOption {
  id: string;
  name: string;
  turn: number;
  /** The turn we would both play at. */
  newTurn: number;
}
export type SwitchRequest = SwitchOption & { expiresInMs: number };
export interface PartnerSwitchState {
  /** My partner switched away; players behind me are being asked. */
  seeking: boolean;
  /** A partnerless player ahead of me whose turn I may join. */
  offer: { id: string; name: string; turn: number } | null;
  options: Array<SwitchOption & { declined: boolean }>;
  sent: SwitchRequest | null;
  received: SwitchRequest[];
}

export type MyStatus =
  | { status: 'NOT_IN_QUEUE'; stats: Stats }
  | {
      status: EntryStatus;
      queueNumber: number;
      joinedAt: string;
      position: number | null;
      groupsAhead: number | null;
      playersAhead: number | null;
      playersBehind: number | null;
      /** Whose turn comes right before mine (null when I'm not waiting). */
      turnAfter: { kind: 'QUEUE' | 'CURRENT_MATCH' | 'NOBODY'; players: PlayerRef[] } | null;
      estimatedStartAt: string | null;
      averageMatchSeconds: number | null;
      partner: PlayerRef | null;
      match: MyMatch | null;
      /** Null when I can't change partner (playing, or no partner yet). */
      partnerSwitch: PartnerSwitchState | null;
      isChampion: boolean;
      isController: boolean;
      championStreak: number;
      stats: Stats;
    };

export interface QueueGroup {
  position: number;
  complete: boolean;
  players: Array<PlayerRef & { queueNumber: number }>;
}

export interface TableMatch {
  id?: string;
  version?: number;
  matchNumber: number;
  matchType: MatchType;
  status: MatchStatus;
  championSide: Side | null;
  teamA: PlayerRef[];
  teamB: PlayerRef[];
  checkedIn: PlayerRef[];
  readyAt: string | null;
  checkInDeadline: string | null;
  startedAt: string | null;
  pauseReason: string | null;
  withdrawn?: PlayerRef[];
  resultReport?: { reportedBy: PlayerRef; winnerSide: Side; scores: Scores | null; reportedAt: string } | null;
}

export interface RecentResult {
  matchNumber: number;
  matchType: MatchType;
  teamA: PlayerRef[];
  teamB: PlayerRef[];
  winnerSide: Side | null;
  scores: Scores | null;
  forfeit: boolean;
  completedAt: string | null;
  durationSeconds: number | null;
}

export interface TableState {
  session: { status: string; openedAt: string } | null;
  /** Player an admin picked to decide match results (null = none). */
  controller: { id?: string; name: string } | null;
  currentMatch: TableMatch | null;
  champions: { players: PlayerRef[]; format: MatchType | null; streak: number } | null;
  nextUp: QueueGroup | null;
  upcoming: QueueGroup[];
  waitingCount: number;
  recentResults: RecentResult[];
  settings: { allowSingles: boolean; allowManualAssignment: boolean; winnerStreakLimit: number | null; checkInTimeoutSeconds: number };
  serverTime: string;
}

export type JoinOutcome = 'JOINED' | 'ALREADY_IN_QUEUE' | 'ALREADY_PLAYING';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Array<{ path: string; message: string }> };
}

export interface Paged<T> {
  total: number;
  page: number;
  limit: number;
  items: T[];
}

export interface HistoryMatch {
  id: string;
  matchNumber: number;
  matchType: MatchType;
  status: 'COMPLETED' | 'CANCELLED';
  teamA: PlayerRef[];
  teamB: PlayerRef[];
  winnerSide: Side | null;
  scores: Scores | null;
  forfeit: boolean;
  cancelReason: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationSeconds: number | null;
  result?: 'WON' | 'LOST' | 'CANCELLED';
}

export interface PlayerProfile {
  player: {
    id: string;
    name: string;
    totalWins: number;
    totalMatches: number;
    losses: number;
    winRate: number;
    currentStreak: number;
    bestStreak: number;
    memberSince: string;
  };
  recentMatches: HistoryMatch[];
}

export interface LeaderboardRow {
  rank: number;
  id: string;
  name: string;
  wins: number;
  matches: number;
  winRate: number;
  bestStreak: number;
}

// ------------------------------------------------------------------ admin

export type QrMode = 'ROTATING' | 'STATIC' | 'BOTH';

export interface QueueConfiguration {
  autoRequeueLosers: boolean;
  autoStartMatches?: boolean;
  requeueRetiredChampions: boolean;
  checkInTimeoutSeconds: number;
  requireResultConfirmation: boolean;
  qrMode: QrMode;
  qrRotationSeconds: number;
  dailyResetTime: string;
  timezone: string;
  allowedEmailDomains: string[];
}

export interface AdminSettings {
  version: number;
  maxPlayers: number;
  winnerStreakLimit: number | null;
  allowSingles: boolean;
  allowManualAssignment: boolean;
  queueConfiguration: QueueConfiguration;
  staticQrVersion: number;
  updatedAt: string | null;
}

export interface AdminQrInfo {
  mode: QrMode;
  static: { version: number; url: string; dataUrl: string } | null;
  displayUrl: string;
}

export interface AdminPlayer extends User {
  queue: { status: EntryStatus; queueNumber: number } | null;
}

export interface ActivityLogItem {
  id: string;
  action: string;
  user: { id: string; name: string } | null;
  performedBy: { id: string | null; name: string };
  matchId: string | null;
  previousState: unknown;
  newState: unknown;
  message: string | null;
  timestamp: string;
}

export interface Analytics {
  since: string;
  timezone: string;
  daily: Array<{ date: string; matches: number }>;
  byHour: number[];
  matchesCompleted: number;
  matchesCancelled: number;
  averageDurationSeconds: number | null;
  singles: number;
  doubles: number;
  forfeits: number;
  queueJoins: number;
  leaderboard: Array<{ rank: number; id: string; name: string; wins: number; matches: number; winRate: number; bestStreak: number }>;
}
