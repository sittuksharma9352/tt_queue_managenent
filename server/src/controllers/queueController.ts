import type { RequestHandler } from 'express';
import type { EngineDeps } from '../services/engine/context.js';
import * as queueService from '../services/queueService.js';
import * as switchService from '../services/partnerSwitchService.js';
import * as viewService from '../services/viewService.js';

export function createQueueController(deps: EngineDeps) {
  const join: RequestHandler = async (req, res) => {
    const outcome = await queueService.joinQueue(deps, req.user!.id, { qrToken: req.body.qrToken as string });
    res.status(outcome === 'JOINED' ? 201 : 200).json({ outcome, me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const quit: RequestHandler = async (req, res) => {
    const result = await queueService.leaveQueue(deps, req.user!.id);
    res.json({ ...result, me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const checkIn: RequestHandler = async (req, res) => {
    const result = await queueService.checkIn(deps, req.user!.id);
    res.json({ ...result, me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const me: RequestHandler = async (req, res) => {
    res.json({ me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const state: RequestHandler = async (_req, res) => {
    res.json(await viewService.getTableView(deps, { includeIds: true }));
  };

  const requestSwitch: RequestHandler = async (req, res) => {
    await switchService.requestSwitch(deps, req.user!.id, req.body.userId as string);
    res.status(201).json({ me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const cancelSwitch: RequestHandler = async (req, res) => {
    await switchService.cancelSwitch(deps, req.user!.id);
    res.json({ me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const respondSwitch: RequestHandler = async (req, res) => {
    await switchService.respondSwitch(deps, req.user!.id, req.body.userId as string, req.body.accept as boolean);
    res.json({ me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  const answerOffer: RequestHandler = async (req, res) => {
    await switchService.answerOffer(deps, req.user!.id, req.body.userId as string, req.body.accept as boolean);
    res.json({ me: await viewService.getMyStatus(deps, req.user!.id) });
  };

  return { join, quit, checkIn, me, state, requestSwitch, cancelSwitch, respondSwitch, answerOffer };
}
