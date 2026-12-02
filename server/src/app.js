import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { incidentsRouter } from './routes/incidents.js';
import { invitesRouter } from './routes/invites.js';

export function createApp({ droneAssociationService, participantLocationService, collaborationService } = {}) {
  const app = express();
  app.locals.droneAssociationService = droneAssociationService;
  app.locals.participantLocationService = participantLocationService;
  app.locals.collaborationService = collaborationService;

  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', healthRouter);
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/invites', invitesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
