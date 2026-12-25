import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { DisplayQrPanel } from '../components/display/DisplayQrPanel';
import { DisplayResultControls } from '../components/display/DisplayResultControls';
import { MyTurnStrip } from '../components/display/MyTurnStrip';
import { Logo } from '../components/layout/Logo';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { useCountdown } from '../hooks/useCountdown';
import { useElapsed } from '../hooks/useElapsed';
import { useLiveResource } from '../hooks/useLiveResource';
import { useNow } from '../hooks/useNow';
import { api } from '../lib/api';
import { formatDuration, teamNames } from '../lib/format';
import type { PlayerRef, QueueGroup, TableMatch, TableState } from '../types/api';

/**
 * Public TV board (/display?key=…). No login. Uses the public API, which returns names only –
 * never ids, emails or employee IDs. The display key only unlocks the join QR code.
 * The same board is the TV tab inside the app (`inApp`), with the viewer's own status and, for an
 * admin or the match controller, the controls.
 */

const t = {
  h1: 'text-[clamp(28px,3.2vw,64px)]',
  h2: 'text-[clamp(20px,2vw,40px)]',
  body: 'text-[clamp(14px,1.25vw,24px)]',
  small: 'text-[clamp(12px,0.95vw,18px)]',
  label: 'text-[clamp(11px,0.85vw,16px)] font-bold tracking-[0.15em] uppercase',
};

function useWakeLockAndIdleCursor() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    // Keep the TV awake where supported (re-acquired when the tab becomes visible again).
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    const acquire = () => {
      if (document.visibilityState === 'visible') nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    // Hide the mouse pointer after 3 s without movement.
    let timer = window.setTimeout(() => setIdle(true), 3000);
    const move = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), 3000);
    };
    window.addEventListener('mousemove', move);
    return () => {
      document.removeEventListener('visibilitychange', acquire);
      window.removeEventListener('mousemove', move);
      window.clearTimeout(timer);
      void lock?.release().catch(() => undefined);
    };
  }, []);
  return idle;
}

function Names({ players, align = 'left' }: { players: PlayerRef[]; align?: 'left' | 'right' }) {
  return (
    <div className={`space-y-1 ${align === 'right' ? 'text-right' : ''}`}>
      {players.map((p, i) => (
        <p key={i} className={`${t.h2} leading-tight font-extrabold text-white [overflow-wrap:anywhere]`}>
          {p.name}
        </p>
      ))}
    </div>
  );
}

function NowPlaying({ match, champions }: { match: TableMatch | null; champions: TableState['champions'] }) {
  const left = useCountdown(match?.status === 'READY' ? match.checkInDeadline : null);
  const elapsed = useElapsed(match && match.status !== 'READY' ? match.startedAt : null);

  if (!match) {
    return (
      <section className="flex flex-1 flex-col items-center justify-center rounded-3xl bg-white/5 p-[3%] text-center ring-1 ring-white/10">
        {champions ? (
          <>
            <p className={`${t.label} text-accent-300`}>👑 Holding the table · streak {champions.streak}</p>
            <p className={`${t.h1} mt-3 font-black text-white`}>{teamNames(champions.players)}</p>
            <p className={`${t.body} mt-3 text-white/70`}>Waiting for challengers – scan the QR code to play them!</p>
          </>
        ) : (
          <>
            <p className="text-[clamp(48px,6vw,120px)]" aria-hidden="true">
              🏓
            </p>
            <p className={`${t.h1} font-black text-white`}>The table is free</p>
            <p className={`${t.body} mt-2 text-white/70`}>Scan the QR code to start a game.</p>
          </>
        )}
      </section>
    );
  }

  const status: Record<string, string> = {
    READY: '📣 Players to the table!',
    IN_PROGRESS: 'Now playing',
    RESULT_PENDING: 'Confirming result…',
    PAUSED: 'Paused',
    DISPUTED: 'Waiting for admin',
  };
  const checked = new Set(match.checkedIn.map((p) => p.name));
  const side = (players: PlayerRef[], champion: boolean, align: 'left' | 'right') => (
    <div className={`min-w-0 flex-1 rounded-2xl p-[4%] ${champion ? 'bg-accent-300/15 ring-2 ring-accent-300/60' : 'bg-white/5 ring-1 ring-white/10'}`}>
      <p className={`${t.label} mb-2 ${champion ? 'text-accent-300' : 'text-white/50'} ${align === 'right' ? 'text-right' : ''}`}>{champion ? '👑 Champions' : match.championSide ? 'Challengers' : 'Team'}</p>
      <Names players={players} align={align} />
      {match.status === 'READY' && (
        <div className={`mt-3 flex flex-wrap gap-2 ${align === 'right' ? 'justify-end' : ''}`}>
          {players.map((p, i) => (
            <span key={i} className={`${t.small} rounded-full px-3 py-0.5 font-semibold ${checked.has(p.name) ? 'bg-accent-300 text-brand-950' : 'bg-white/10 text-white/70'}`}>
              {checked.has(p.name) ? '✓' : '…'} {p.name.split(' ')[0]}
            </span>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <section className={`flex flex-1 flex-col rounded-3xl p-[2.5%] ring-1 ${match.status === 'READY' ? 'animate-pulse-slow bg-amber-400/10 ring-amber-300/40' : 'bg-white/5 ring-white/10'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className={`${t.h2} font-black ${match.status === 'READY' ? 'text-amber-300' : 'text-accent-300'}`}>{status[match.status] ?? match.status}</p>
        <p className={`${t.body} text-white/70 tabular-nums`}>
          Match #{match.matchNumber} · {match.matchType === 'DOUBLES' ? 'Doubles' : 'Singles'}
          {elapsed !== null && ` · ${formatDuration(elapsed)}`}
          {left !== null && <span className="font-bold text-amber-300"> · check in: {formatDuration(left)}</span>}
        </p>
      </div>
      <div className="mt-[2%] flex flex-1 items-center gap-[2%]">
        {side(match.teamA, match.championSide === 'A', 'left')}
        <span className={`${t.h2} shrink-0 rounded-full bg-accent-300 px-[1.2vw] py-[0.4vw] font-black text-brand-950`}>VS</span>
        {side(match.teamB, match.championSide === 'B', 'right')}
      </div>
      {champions && champions.streak > 0 && (
        <p className={`${t.small} mt-[1.5%] text-center text-white/60`}>Champions' winning streak: {champions.streak}</p>
      )}
    </section>
  );
}

function Queue({ groups, waitingCount, myId }: { groups: QueueGroup[]; waitingCount: number; myId?: string }) {
  // Someone looking at their own screen can scroll; a wall TV cannot.
  const shown = myId ? groups : groups.slice(0, 12);
  return (
    <section className="rounded-3xl bg-white/5 p-[2.5%] ring-1 ring-white/10">
      <div className="mb-[1.5%] flex items-baseline justify-between">
        <h2 className={`${t.h2} font-black text-white`}>Queue</h2>
        <p className={`${t.small} text-white/60`}>{waitingCount} waiting</p>
      </div>
      {shown.length === 0 ? (
        <p className={`${t.body} py-[2%] text-white/60`}>Nobody is waiting. Scan the QR code to be next!</p>
      ) : (
        <ol className="grid gap-[1vw] sm:grid-cols-2">
          {shown.map((g) => (
            <li key={g.position} className={`flex items-center gap-[1vw] rounded-2xl px-[1.2vw] py-[max(0.8vw,8px)] ${g.position === 1 ? 'bg-accent-300 text-brand-950' : 'bg-white/5 text-white'} ${g.players.some((p) => p.id && p.id === myId) ? 'ring-3 ring-amber-300' : ''}`}>
              <span className={`${t.h2} w-[2.2em] shrink-0 text-center font-black tabular-nums`}>{g.position}</span>
              <span className="min-w-0 flex-1">
                <span className={`${t.body} block font-bold [overflow-wrap:anywhere]`}>{teamNames(g.players)}</span>
                {!g.complete && <span className={`${t.small} ${g.position === 1 ? 'text-brand-950/70' : 'text-amber-300'}`}>waiting for a partner</span>}
              </span>
              {g.position === 1 && <span className={`${t.small} mr-2 shrink-0 font-black uppercase`}>Next</span>}
            </li>
          ))}
        </ol>
      )}
      {groups.length > shown.length && <p className={`${t.small} mt-[1%] text-white/50`}>+ {groups.length - shown.length} more teams</p>}
    </section>
  );
}

function Recent({ results }: { results: TableState['recentResults'] }) {
  if (results.length === 0) return null;
  return (
    <section className="rounded-3xl bg-white/5 p-[6%] ring-1 ring-white/10">
      <p className={`${t.label} mb-2 text-white/60`}>Latest results</p>
      <ul className="space-y-2">
        {results.slice(0, 3).map((r) => {
          const winners = r.winnerSide === 'A' ? r.teamA : r.teamB;
          const losers = r.winnerSide === 'A' ? r.teamB : r.teamA;
          const score = r.scores ? (r.winnerSide === 'A' ? `${r.scores.teamA}–${r.scores.teamB}` : `${r.scores.teamB}–${r.scores.teamA}`) : null;
          return (
            <li key={r.matchNumber} className={`${t.small} text-white/80`}>
              <span className="font-bold text-white">🏆 {teamNames(winners)}</span> beat {teamNames(losers)}
              {score && <span className="font-bold text-accent-300 tabular-nums"> {score}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Clock() {
  const now = useNow(1000);
  return <span className="tabular-nums">{new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>;
}

export function DisplayPage({ inApp = false }: { inApp?: boolean }) {
  const [params] = useSearchParams();
  const key = params.get('key');
  const { connected } = useRealtime();
  const { user } = useAuth();
  const table = useLiveResource(async () => (await api.get<TableState>(user ? '/queue/state' : '/public/state')).data);
  const canControl = !!user && (user.role === 'ADMIN' || (!!table.data?.controller?.id && table.data.controller.id === user.id));
  const idle = useWakeLockAndIdleCursor() && !inApp;
  const rootRef = useRef<HTMLDivElement>(null);

  // Safety net: refetch every 30 s in case a socket event was missed (e.g. TV Wi-Fi blips).
  useEffect(() => {
    const id = window.setInterval(() => void table.refresh(), 30_000);
    return () => window.clearInterval(id);
  }, [table.refresh]);

  // Login restored after the first load: switch to the private state (it carries ids).
  const userId = user?.id;
  useEffect(() => {
    if (userId) void table.refresh();
  }, [userId, table.refresh]);

  useEffect(() => {
    if (!inApp) document.title = 'TT Arena – Live table';
  }, [inApp]);

  const s = table.data;
  return (
    <div ref={rootRef} className={`flex ${inApp ? 'min-h-[calc(100dvh-3.5rem)] overflow-y-auto p-3 lg:p-[1.8vw]' : 'min-h-dvh p-[1.8vw]'} flex-col bg-gradient-to-br from-brand-950 via-[#06381b] to-brand-900 text-white ${idle ? 'cursor-none' : ''}`}>
      {inApp && <MyTurnStrip />}
      <header className="mb-[1.5vw] flex items-center justify-between">
        {inApp ? (
          <h1 className={`${t.h2} font-black`}>Live table</h1>
        ) : (
          <div className="origin-left scale-[1.4] lg:scale-[1.8]">
            <Logo light />
          </div>
        )}
        <div className={`${t.body} flex items-center gap-[1.5vw] text-white/80`}>
          <span className={`items-center gap-2 ${inApp ? "hidden" : "flex"}`} title={connected ? 'Live' : 'Reconnecting'}>
            <span className={`size-[0.7em] rounded-full ${connected ? 'animate-pulse bg-accent-300' : 'bg-amber-400'}`} />
            {connected ? 'Live' : 'Reconnecting…'}
          </span>
          <span className={`${t.h2} font-black text-white`}>
            <Clock />
          </span>
          <button
            type="button"
            onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void rootRef.current?.requestFullscreen().catch(() => undefined))}
            className={`${t.small} rounded-lg px-3 py-1 ring-1 ring-white/20 hover:bg-white/10 ${idle ? 'opacity-0' : ''}`}
          >
            ⛶ Full screen
          </button>
        </div>
      </header>

      {!s ? (
        <div className={`${t.h2} flex flex-1 items-center justify-center text-white/70`}>{table.error ? 'Cannot reach the server – retrying…' : 'Loading…'}</div>
      ) : (
        <main className="grid flex-1 gap-[max(1.5vw,12px)] lg:grid-cols-[1fr_minmax(260px,28vw)]">
          <div className="flex min-w-0 flex-col gap-[max(1.5vw,12px)]">
            <NowPlaying match={s.currentMatch} champions={s.champions} />
            <DisplayResultControls state={s} onChanged={() => void table.refresh()} />
            <Queue groups={s.upcoming} waitingCount={s.waitingCount} myId={userId} />
          </div>
          <aside className="mx-auto flex w-full max-w-md flex-col gap-[1.5vw] lg:max-w-none">
            {(!inApp || canControl) && <DisplayQrPanel displayKey={key} viaLogin={canControl} />}
            <Recent results={s.recentResults} />
          </aside>
        </main>
      )}
      {table.error && s && <p className={`${t.small} mt-2 text-center text-amber-300`}>Connection lost – showing the last known state.</p>}
    </div>
  );
}
