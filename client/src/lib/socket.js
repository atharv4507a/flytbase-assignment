import { io } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || undefined;

export function createSocketClient(sessionToken) {
  return io(SOCKET_URL, {
    autoConnect: true,
    transports: ['websocket', 'polling'],
    auth: sessionToken ? { token: sessionToken } : {},
  });
}
