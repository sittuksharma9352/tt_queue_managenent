import type { RequestHandler } from 'express';
import type { EngineDeps } from '../services/engine/context.js';
import * as matchService from '../services/matchService.js';
import * as playerService from '../services/playerService.js';
import * as viewService from '../services/viewService.js';
import { historyQuery, objectId } from '../validators/gameSchemas.js';

export function createMatchController(deps: EngineDeps) {
  const param = (raw: unknown) => objectId.parse(raw);

  const report: RequestHandler = async (req, res) => {
    const result = await matchService.reportResult(deps, req.user!.id, param(req.params.id), req.body);
    res.json({ ...result, me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const confirm: RequestHandler = async (req, res) => {
    const result = await matchService.confirmResult(deps, req.user!.id, param(req.params.id));
    res.json({ ...result, me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const reject: RequestHandler = async (req, res) => {
    const result = await matchService.rejectResult(deps, req.user!.id, param(req.params.id));
    res.json({ ...result, me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const history: RequestHandler = async (req, res) => {
    const q = historyQuery.parse(req.query);
    res.json(await playerService.getMatchHistory({ page: q.page, limit: q.limit, userId: q.mine === 'true' ? req.user!.id : undefined }));
  };

  const profile: RequestHandler = async (req, res) => {
    const id = req.params.id === 'me' ? req.user!.id : param(req.params.id);
    res.json(await playerService.getPlayerProfile(id));
  };

  const leaderboard: RequestHandler = async (_req, res) => {
    res.json({ items: await playerService.getLeaderboard(10) });
  };

  return { report, confirm, reject, history, profile, leaderboard };
}
