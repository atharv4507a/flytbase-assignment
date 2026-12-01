import { io } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || undefined;

export function createSocketClient() {
  return io(SOCKET_URL, {
    autoConnect: true,
    transports: ['websocket', 'polling'],
  });
}
