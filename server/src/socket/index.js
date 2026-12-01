import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env.js';

export function createSocketServer(httpServer) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    console.log(`[socket] Client connected: ${socket.id}`);

    socket.on('system:ping', (ack) => {
      if (typeof ack === 'function') {
        ack({ ok: true, serverTs: Date.now() });
      }
    });

    socket.on('disconnect', (reason) => {
      console.log(`[socket] Client disconnected: ${socket.id} (${reason})`);
    });
  });

  return io;
}
