# TT Arena – Architecture & Business Rules

This document is the single source of truth for how the queue, partner allocation and
"winner stays" logic behave. The code in `server/src/domain/` implements exactly these rules
and is covered by unit tests in `server/tests/domain/`.

## 1. High-level architecture

```
┌──────────────┐  REST (Axios)   ┌──────────────────────────┐   Mongoose   ┌──────────────┐
│ React + Vite │ ──────────────▶ │ Express API              │ ───────────▶ │ MongoDB Atlas│
│ (client/)    │ ◀────────────── │  routes → controllers →  │  transactions│ (replica set)│
│              │  Socket.IO      │  services → domain (pure)│ ◀─────────── │              │
└──────────────┘ ◀═══════════════│  Socket.IO (emit only)   │              └──────────────┘
                   read-only      └──────────────────────────┘
```

* **Domain layer (`src/domain`)** – pure TypeScript functions, no DB, no Express. Given a
  snapshot (waiting players, current champions, rules) it returns decisions (next match,
  partner changes, who leaves). 100 % unit-testable.
* **Service layer (Phase 3)** – opens a MongoDB transaction, loads the snapshot, calls the
  domain, persists the result, writes activity logs, then emits Socket.IO events *after
  commit*.
* **Socket.IO** – server → client broadcast only. Clients never mutate state through sockets;
  every change goes through an authenticated REST endpoint.

## 2. Folder structure (target)

```
Tennis_management/
├── docs/ARCHITECTURE.md
├── server/
│   ├── src/
│   │   ├── config/        env validation, DB connection
│   │   ├── models/        Mongoose schemas
│   │   ├── domain/        pure queue / match / pairing logic  ← Phase 1
│   │   ├── services/      transactional use-cases              ← Phase 3
│   │   ├── controllers/   HTTP handlers                        ← Phase 2-3
│   │   ├── routes/        Express routers                      ← Phase 2-3
│   │   ├── middleware/    auth, roles, validation, rate limit  ← Phase 2
│   │   ├── realtime/      Socket.IO server + emitters          ← Phase 4
│   │   ├── app.ts         Express app
│   │   └── server.ts      bootstrap (DB + HTTP + sockets)
│   └── tests/
└── client/                React + Vite + Tailwind              ← Phase 5+
```

## 3. Agreed business decisions

| # | Topic | Rule |
|---|-------|------|
| 1 | Pairing | Players are paired **while waiting** (stable pairs). A pair's priority = the smaller queue number of its two members. |
| 2 | Losers | Go straight back to the **end of the queue** (default, `autoRequeueLosers` on), together, so the table never runs dry. An admin can turn this off; then losers must scan again. |
| 3 | Streak limit | Disabled by default. When reached, champions retire; they are re-queued at the end if `requeueRetiredChampions` (default **on**). |
| 4 | Singles → doubles | A solo champion is upgraded to doubles automatically when ≥3 players are waiting. Doubles → singles only by admin. |
| 5 | Winner quits | The remaining winner keeps the table and gets the first unpaired waiting player as partner. |
| 6 | No-show | Called players must check in within `checkInTimeoutSeconds` (default 120) or they are skipped (`NO_SHOW`). |
| 7 | Result | A player reports the result; an **admin** confirms it (players cannot confirm). Admin reject → back to `IN_PROGRESS`, players report again. Admin can always declare directly. With "Admin must confirm results" off, a report counts immediately. |
| 8 | QR | `ROTATING` (token shown on public display, changes every 60 s) or `STATIC`, or both – configurable, default rotating. |
| 9 | Daily reset | Session closes at `dailyResetTime`; all active entries become `EXPIRED`. |

## 4. Queue entry state machine

```
              join (QR)
                 │
                 ▼
  ┌──────────► WAITING ───────── quit ─────────► LEFT
  │              │  (admin remove ► REMOVED, session close ► EXPIRED)
  │   match      │ called into next match
  │ cancelled    ▼
  ├────────── CALLED ───── quit ─► LEFT  /  check-in timeout ─► NO_SHOW
  │              │ match started
  │              ▼
  └────────── ON_TABLE ── lost ─► LOST
   (challenger    │  ├─ streak limit ─► RETIRED
    returns on    │  └─ quit ─► LEFT
    cancel)       └─ won ─► stays ON_TABLE (champion)
```

Active statuses: `WAITING`, `CALLED`, `ON_TABLE`. A user may have **at most one** active entry
(enforced by a partial unique index on `queueentries.userId` where `active: true`).

## 5. Match state machine

```
READY ──start──► IN_PROGRESS ──report──► RESULT_PENDING ──admin confirm──► COMPLETED
  │                 │   ▲ ▲                  │
  │                 │   │ └── admin reject ──┤   (players report again)
  │                 │   └──resume── PAUSED ◄─┴── player quit during match
  │                 │                 │      (DISPUTED: legacy state, admin declares)
  │                 └─admin declare───┼────────────────────────────────────► COMPLETED
  └───────────────── cancel (from any non-terminal state) ─────────────────► CANCELLED
                                      └─ forfeit ──────────────────────────► COMPLETED
```

Only **one** non-terminal match may exist per session (partial unique index on
`matches.sessionId` where `active: true`) → simultaneous matches on the table are impossible.

## 6. Allocation algorithm (planner)

Run whenever no active match exists (after join, quit, result, cancel).

1. **Normalize**: pair unpaired waiting players FIFO (1st unpaired with 2nd unpaired, …).
   Existing pairs are never broken. Invariant: at most one unpaired waiting player.
2. **Table empty** (no champions):
   * ≥2 complete pairs → **DOUBLES**: pair #1 (Team A) vs pair #2 (Team B).
   * else 2–3 waiting and singles allowed → **SINGLES**: first two by queue number.
   * else wait.
3. **Doubles champions (2 players)**: next pair challenges. No pair → wait.
4. **Solo champion (1 player)**:
   * ≥3 waiting → **DOUBLES**: champion + first unpaired player (or, if none, the earliest
     player of pair #2) vs pair #1.
   * champion was a singles winner and 1–2 waiting → **SINGLES** vs first waiting player.
   * otherwise wait (admin may perform a controlled transition).
5. **Singles upgrade**: a SINGLES match that is still `READY` (not started) is cancelled and
   re-formed as DOUBLES as soon as the planner could form doubles (e.g. P1 vs P2 is called,
   then P3 and P4 scan). A singles match that has started is never interrupted.
6. When a player is taken out of a pair (singles or champion partner), the left-behind partner
   becomes unpaired but **keeps their queue number** (no loss of priority).

### Partner replacement example (from requirements)

Queue `P1+P2`, `P3+P4`, `P5` (unpaired). P2 quits → P1 unpaired → P1 + P5 form a pair with
priority 1 → next match `P1+P5` vs `P3+P4`. If nobody is unpaired, P1 waits with priority 1 and
the next player who joins becomes P1's partner; meanwhile `P3+P4` vs `P5+P6` can play.

## 7. Concurrency strategy

* Every state-changing use-case runs inside a MongoDB **transaction**.
* `GameSession` and `Match` use Mongoose **optimistic concurrency** (`__v`); two admins
  updating the same match → the second gets `409 Conflict` and must refresh.
* Queue numbers and match numbers come from an atomic `$inc` counter document.
* DB-level guarantees: one active queue entry per user, one active match per session,
  one open session per table, unique (session, queueNumber).
* Server restart: all state lives in MongoDB, so on boot the service re-reads the open
  session and re-arms check-in timers from `calledAt` timestamps.

## 8. REST API (Phase 3)

All mutating endpoints run in one transaction holding the table lock and publish realtime events
only after commit. Admin match endpoints accept an optional `version` (the match `__v` from
`/api/queue/state`) → `409 STALE_UPDATE` if someone else changed it first.

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/api/queue/join` `{qrToken}` | player | QR scan → join (idempotent) |
| POST | `/api/queue/quit` | player | all four quit flows |
| POST | `/api/queue/check-in` | player | confirm presence; auto-starts when all are in |
| GET | `/api/queue/me` | player | position, partner, opponents, match status, stats |
| GET | `/api/queue/state` | player | full live table state |
| POST | `/api/matches/:id/report` `{winnerSide, scores?}` | player in match | report result |
| POST | `/api/admin/matches/:id/confirm-result` · `/reject-result` | admin | accept the reported result / send the match back to playing |
| GET | `/api/matches/history?mine=true` | player | match history |
| GET | `/api/players/leaderboard` | player | top 10 by wins (name + public stats only) |
| GET | `/api/players/:id` (`me`) | player | profile + stats |
| POST | `/api/admin/matches/:id/start` · `/declare-winner` · `/cancel` · `/forfeit` · `/replace-player` | admin | match control |
| POST | `/api/admin/queue/add` · `/remove` · `/reassign` | admin | queue control |
| POST | `/api/admin/session/close` | admin | end the day |
| GET/PATCH | `/api/admin/settings` | admin | game rules |
| GET | `/api/admin/qr` · POST `/qr/rotate-static` · `/display-key/rotate` | admin | QR codes |
| GET/PATCH | `/api/admin/players[/:id]` | admin | player management |
| GET | `/api/admin/activity-logs` · `/analytics` | admin | audit + analytics |
| GET | `/api/public/state` | anyone | TV board (names only) |
| GET | `/api/public/qr?key=` | display | rotating QR (needs display key) |

## 9. Realtime (Phase 4)

Socket.IO on the same port as the API. **Server → client only**: the server registers no
handlers for client events, so a client can never change game state through a socket.

**Connecting**: `io(API_URL, { auth: { token: accessToken } })`. Without a token the socket is a
public display connection.

| Room | Who | Receives |
|---|---|---|
| `public` | no token (office TV) | broadcast events, **sanitized** (no ids, emails, employee IDs) |
| `authenticated` | any logged-in user | broadcast events in full |
| `user:<id>` | that user | personal events: `partner:*`, `player:notification`, `auth:revoked` |
| `admins` | admins | admin alerts (paused / disputed matches) |

Events: `player:joined`, `player:left`, `queue:updated`, `partner:assigned`, `partner:changed`,
`match:ready`, `match:started`, `match:paused`, `match:resumed`, `match:result-reported`,
`match:disputed`, `match:cancelled`, `match:completed`, `winner:declared`,
`player:notification`, `session:closed`, `auth:revoked`, plus `connection:ready` on connect.

**Client contract**: treat events as hints. On `queue:updated` (sent after every committed change)
and on every (re)connect, refetch `GET /api/queue/me` + `/api/queue/state` (or
`/api/public/state` for the TV). This makes missed events during a network drop harmless.

**Token lifecycle**: the socket is disconnected when its access token expires or when an admin
suspends the user / changes their role (`auth:revoked`). The client refreshes the token via
`POST /api/auth/refresh` and reconnects.
