import { Router } from 'express';
import { getDatabaseHealth } from '../config/db.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  const database = getDatabaseHealth();
  const payload = {
    ok: true,
    status: database.connected ? 'ok' : 'degraded',
    service: 'flytbase-incident-server',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database,
  };

  res.status(200).json(payload);
});
