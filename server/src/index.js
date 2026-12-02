import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectToDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { DroneAssociationService, relayDroneTelemetry } from './services/droneAssociationService.js';
import { ParticipantLocationService } from './services/participantLocationService.js';
import { CollaborationService } from './services/collaborationService.js';
import { SimulatorGateway } from './services/simulatorGateway.js';
import { createSocketServer } from './socket/index.js';

async function bootstrap() {
  const databaseConnected = await connectToDatabase();
  let io;
  const droneAssociationService = new DroneAssociationService({
    gateway: null,
    onAssociationChange: (event) => {
      if (io) io.to(`incident:${event.incidentId}`).emit('drone:association', event);
    },
  });
  const participantLocationService = new ParticipantLocationService();
  const collaborationService = new CollaborationService();
  const simulatorGateway = new SimulatorGateway({
    url: env.SIMULATOR_URL,
    onTelemetry: (envelope) => relayDroneTelemetry(io, droneAssociationService, envelope),
    onConnectionChange: (connected) => {
      if (!io) return;
      for (const deviceId of droneAssociationService.associatedDeviceIds()) {
        const incidentId = droneAssociationService.incidentIdForDevice(deviceId);
        io.to(`incident:${incidentId}`).emit('drone:gateway-status', {
          incidentId,
          deviceId,
          connected,
          receivedAt: new Date().toISOString(),
        });
      }
    },
    onDeviceRemoved: (deviceId) => {
      if (!io) return;
      const incidentId = droneAssociationService.incidentIdForDevice(deviceId);
      if (!incidentId) return;
      io.to(`incident:${incidentId}`).emit('drone:gateway-status', {
        incidentId,
        deviceId,
        connected: true,
        unavailable: true,
        receivedAt: new Date().toISOString(),
      });
    },
  });
  droneAssociationService.gateway = simulatorGateway;

  const app = createApp({ droneAssociationService, participantLocationService, collaborationService });
  const httpServer = http.createServer(app);
  io = createSocketServer(httpServer, { collaborationService });
  app.locals.io = io;

  if (databaseConnected) {
    await droneAssociationService.loadAssociations().catch((error) => {
      console.warn('[simulator] Could not load drone associations:', error);
    });
  }
  mongoose.connection.on('connected', () => {
    void droneAssociationService.loadAssociations().catch((error) => {
      console.warn('[simulator] Could not reload drone associations:', error);
    });
  });
  void simulatorGateway.start().catch((error) => {
    console.warn('[simulator] Gateway could not start:', error);
  });

  httpServer.listen(env.PORT, () => {
    console.log(`[server] Listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down...`);
    simulatorGateway.stop();
    io.close();
    httpServer.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((error) => {
  console.error('[server] Fatal startup error:', error);
  process.exit(1);
});
