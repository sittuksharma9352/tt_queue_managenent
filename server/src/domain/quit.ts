import { DomainError } from './errors.js';
import { isMatchUnderway } from './stateMachines.js';
import type { EntryStatus, MatchStatus, QuitType } from './types.js';

export interface QuitContext {
  entryStatus: EntryStatus;
  /** Status of the active match, if one exists. */
  activeMatchStatus: MatchStatus | null;
  /** Whether the player is one of the active match's players. */
  inActiveMatch: boolean;
}

/**
 * Decides which quit flow applies:
 * - QUIT_QUEUE: waiting player → remove, partner re-paired.
 * - QUIT_BEFORE_MATCH: player is in the READY (called) match → cancel that match, the rest go
 *   back with their original priority, then re-plan (replacement comes from unpaired players).
 * - QUIT_DURING_MATCH: match underway → pause; admin resolves (forfeit / replace / cancel).
 * - QUIT_AFTER_MATCH: champion holding the table between matches → leaves, partner keeps table.
 */
export function classifyQuit(ctx: QuitContext): QuitType {
  switch (ctx.entryStatus) {
    case 'WAITING':
      return 'QUIT_QUEUE';
    case 'CALLED':
      return 'QUIT_BEFORE_MATCH';
    case 'ON_TABLE': {
      if (ctx.inActiveMatch && ctx.activeMatchStatus !== null) {
        if (ctx.activeMatchStatus === 'READY') return 'QUIT_BEFORE_MATCH';
        if (isMatchUnderway(ctx.activeMatchStatus)) return 'QUIT_DURING_MATCH';
      }
      return 'QUIT_AFTER_MATCH';
    }
    default:
      throw new DomainError('NOT_ACTIVE', `Player is not active (status ${ctx.entryStatus})`);
  }
}
