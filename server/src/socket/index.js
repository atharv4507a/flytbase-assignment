import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env.js';
import { resolveIncidentSession } from '../middleware/auth.js';
import { ParticipantPresenceService } from '../services/participantPresenceService.js';
import { chatMessageSchema } from '@flytbase/shared';
import { parseWithSchema, AppError } from '../utils/errors.js';
import { collaborationParticipantRoom } from '../services/collaborationService.js';

export function createSocketServer(httpServer, { collaborationService } = {}) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });
  const presence = new ParticipantPresenceService({ io });

  io.use(async (socket, next) => {
    try {
      const rawToken = socket.handshake.auth?.token;
      const { participant, incident } = await resolveIncidentSession(rawToken);

      socket.data.participantId = participant._id.toString();
      socket.data.incidentId = incident._id.toString();
      socket.data.incidentStatus = incident.status;
      socket.data.participantRole = participant.role;
      if (env.NODE_ENV !== 'production') {
        console.info(`[socket] Socket authenticated: participant=${participant._id.toString()} incident=${incident._id.toString()}`);
      }
      next();
    } catch (error) {
      next(new Error(error.code || 'SOCKET_UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`[socket] Authenticated participant connected: ${socket.data.participantId}`);
    void presence.connected(socket.data, socket.id).catch((error) => {
      console.warn('[socket] Could not update participant presence:', error);
    });

    socket.on('incident:join', async (payload, ack) => {
      const requestedIncidentId = typeof payload === 'string' ? payload : payload?.incidentId;
      if (env.NODE_ENV !== 'production') {
        console.info(`[socket] incident:join received: participant=${socket.data.participantId} incident=${requestedIncidentId || 'missing'}`);
      }

      try {
        if (!requestedIncidentId) {
          throw new Error('INCIDENT_ID_REQUIRED');
        }

        const { participant, incident } = await resolveIncidentSession(
          socket.handshake.auth?.token,
          requestedIncidentId,
        );

        for (const room of socket.rooms) {
          if (room !== socket.id && (room.startsWith('incident:') || room.startsWith('participant:'))) {
            await socket.leave(room);
          }
        }

        const room = `incident:${incident._id.toString()}`;
        await socket.join(room);
        await socket.join(collaborationParticipantRoom(incident._id, participant._id));

        socket.data.participantId = participant._id.toString();
        socket.data.incidentId = incident._id.toString();
        socket.data.incidentStatus = incident.status;
        socket.data.participantRole = participant.role;

        if (typeof ack === 'function') {
          ack({
            ok: true,
            incidentId: incident._id.toString(),
            participantId: participant._id.toString(),
            readOnly: incident.status === 'CLOSED',
          });
        }
        if (env.NODE_ENV !== 'production') {
          console.info(`[socket] Room join successful: participant=${participant._id.toString()} room=${room}`);
        }
      } catch (error) {
        const code = error.code || error.message || 'SOCKET_JOIN_FAILED';
        if (env.NODE_ENV !== 'production') {
          console.error(`[socket] Room join failed: participant=${socket.data.participantId} incident=${requestedIncidentId || 'missing'} code=${code}`);
        }
        if (typeof ack === 'function') {
          ack({
            ok: false,
            code,
            message:
              code === 'CROSS_INCIDENT_FORBIDDEN'
                ? 'This session is not authorized for the requested incident.'
                : 'Unable to join the incident room.',
            readOnly: false,
          });
        }
      }
    });

    socket.on('chat:send', async (payload, ack) => {
      try {
        if (!collaborationService || !socket.data.incidentId) {
          throw new AppError(403, 'Join an authenticated incident room before sending messages.', 'INCIDENT_ROOM_REQUIRED');
        }
        const incidentId = socket.data.incidentId;
        const incidentRoom = `incident:${incidentId}`;
        if (!socket.rooms.has(incidentRoom)) {
          throw new AppError(403, 'Join an authenticated incident room before sending messages.', 'INCIDENT_ROOM_REQUIRED');
        }
        const { participant, incident } = await resolveIncidentSession(
          socket.handshake.auth?.token,
          incidentId,
        );
        const input = parseWithSchema(chatMessageSchema, payload);
        const result = await collaborationService.createMessage({ incident, participant, input });
        const injectChatBroadcastBug =
  process.env.INJECT_CHAT_BROADCAST_BUG === 'true' &&
  process.env.NODE_ENV !== 'production';

if (!injectChatBroadcastBug) {
  for (const room of result.rooms) {
    io.to(room).emit('chat:message', result.message);
  }
}
        if (typeof ack === 'function') ack({ ok: true, message: result.message });
      } catch (error) {
        if (typeof ack === 'function') {
          ack({
            ok: false,
            code: error.code || 'CHAT_SEND_FAILED',
            error: error.message || 'Unable to send message.',
            details: error.details,
          });
        }
      }
    });

    socket.on('system:ping', (ack) => {
      if (typeof ack === 'function') {
        ack({ ok: true, serverTs: Date.now() });
      }
    });

    socket.on('disconnect', (reason) => {
      for (const room of socket.rooms) {
        if (room !== socket.id && room.startsWith('incident:')) {
          void socket.leave(room);
        }
      }
      void presence.disconnected(socket.data, socket.id).catch((error) => {
        console.warn('[socket] Could not update participant presence:', error);
      });
      console.log(`[socket] Participant disconnected: ${socket.data.participantId} (${reason})`);
    });
  });

  return io;
}
