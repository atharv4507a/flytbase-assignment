import http from 'node:http';
import { createApp } from './app.js';
import { connectToDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { createSocketServer } from './socket/index.js';

async function bootstrap() {
  await connectToDatabase();

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer);

  httpServer.listen(env.PORT, () => {
    console.log(`[server] Listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down...`);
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
