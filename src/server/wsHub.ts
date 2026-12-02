import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  CefrLevel,
  DirectPeerMessage,
  PracticeParticipant,
  PracticeRoom,
  RoomChatMessage,
} from '../domain/types.ts';

interface ConnectedClient {
  ws: WebSocket;
  clientId: string;
  displayName: string;
  level: CefrLevel;
  roomId: string | null;
}

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, PracticeRoom>();
const roomMessages = new Map<string, RoomChatMessage[]>();

function seedInitialRooms() {
  if (rooms.size > 0) return;
  const defaults: PracticeRoom[] = [
    {
      id: 'room_daily_coffee',
      title: 'Morning Coffee & Daily English',
      topic: 'Everyday Introductions & Small Talk',
      level: 'A2',
      maxParticipants: 8,
      hostClientId: 'system_host',
      participants: [],
      createdAt: '2026-12-02T09:00:00.000Z',
    },
    {
      id: 'room_career_fluency',
      title: 'Career Interviews & Workplace English',
      topic: 'Confidence in Meetings & Interviews',
      level: 'B1',
      maxParticipants: 8,
      hostClientId: 'system_host',
      participants: [],
      createdAt: '2026-12-02T10:00:00.000Z',
    },
  ];
  for (const r of defaults) {
    rooms.set(r.id, r);
    roomMessages.set(r.id, [
      {
        id: `msg_welcome_${r.id}`,
        roomId: r.id,
        senderClientId: 'system_host',
        senderName: 'Lisan Host',
        text: `Welcome to "${r.title}". Join with mic or text chat to practice together!`,
        createdAt: r.createdAt,
      },
    ]);
  }
}

seedInitialRooms();

export function getPublicRoomsSnapshot(): {
  rooms: PracticeRoom[];
  onlinePeers: { clientId: string; displayName: string; level: CefrLevel; roomId: string | null }[];
} {
  return {
    rooms: Array.from(rooms.values()),
    onlinePeers: Array.from(clients.values()).map((c) => ({
      clientId: c.clientId,
      displayName: c.displayName,
      level: c.level,
      roomId: c.roomId,
    })),
  };
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastAll(payload: unknown) {
  for (const client of clients.values()) {
    sendJson(client.ws, payload);
  }
}

function broadcastRoom(roomId: string, payload: unknown, excludeClientId?: string) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const p of room.participants) {
    if (excludeClientId && p.clientId === excludeClientId) continue;
    const client = clients.get(p.clientId);
    if (client) sendJson(client.ws, payload);
  }
}

function removeParticipantFromRoom(clientId: string, roomId: string) {
  const room = rooms.get(roomId);
  if (!room) return;
  room.participants = room.participants.filter((p) => p.clientId !== clientId);
  broadcastRoom(roomId, { type: 'rtc:peer-left', clientId });
}

export function attachWsHub(httpServer: HttpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    let activeClientId: string | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'presence:hello') {
        const clientId = String(msg.clientId || '').slice(0, 64);
        if (!clientId) return;
        const displayName = String(msg.displayName || 'Learner').slice(0, 60);
        const level = (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(String(msg.level))
          ? msg.level
          : 'A1') as CefrLevel;

        activeClientId = clientId;
        clients.set(clientId, { ws, clientId, displayName, level, roomId: null });
        broadcastAll({ type: 'state:sync', ...getPublicRoomsSnapshot() });
        return;
      }

      if (!activeClientId) return;
      const client = clients.get(activeClientId);
      if (!client) return;

      if (type === 'room:create') {
        const title = String(msg.title || '').trim().slice(0, 80);
        const topic = String(msg.topic || 'Open Practice').trim().slice(0, 80);
        const level = (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(String(msg.level))
          ? msg.level
          : client.level) as CefrLevel;
        if (!title) return;

        const roomId = `room_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        if (client.roomId) {
          removeParticipantFromRoom(client.clientId, client.roomId);
        }

        const participant: PracticeParticipant = {
          clientId: client.clientId,
          displayName: client.displayName,
          level: client.level,
          muted: false,
        };

        const newRoom: PracticeRoom = {
          id: roomId,
          title,
          topic,
          level,
          maxParticipants: 8,
          hostClientId: client.clientId,
          participants: [participant],
          createdAt: new Date().toISOString(),
        };

        rooms.set(roomId, newRoom);
        roomMessages.set(roomId, []);
        client.roomId = roomId;

        sendJson(ws, { type: 'room:joined', roomId, messages: [] });
        broadcastAll({ type: 'state:sync', ...getPublicRoomsSnapshot() });
        return;
      }

      if (type === 'room:join') {
        const roomId = String(msg.roomId || '');
        const targetRoom = rooms.get(roomId);
        if (!targetRoom) return;
        if (targetRoom.participants.length >= targetRoom.maxParticipants) {
          sendJson(ws, { type: 'room:error', error: 'Room is full (max 8 learners).' });
          return;
        }
        if (client.roomId && client.roomId !== roomId) {
          removeParticipantFromRoom(client.clientId, client.roomId);
        }
        if (!targetRoom.participants.some((p) => p.clientId === client.clientId)) {
          targetRoom.participants.push({
            clientId: client.clientId,
            displayName: client.displayName,
            level: client.level,
            muted: false,
          });
        }
        client.roomId = roomId;
        sendJson(ws, {
          type: 'room:joined',
          roomId,
          messages: roomMessages.get(roomId) || [],
        });
        broadcastRoom(roomId, { type: 'rtc:peer-joined', clientId: client.clientId, displayName: client.displayName }, client.clientId);
        broadcastAll({ type: 'state:sync', ...getPublicRoomsSnapshot() });
        return;
      }

      if (type === 'room:leave') {
        if (client.roomId) {
          removeParticipantFromRoom(client.clientId, client.roomId);
          client.roomId = null;
          broadcastAll({ type: 'state:sync', ...getPublicRoomsSnapshot() });
        }
        return;
      }

      if (type === 'room:mute') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room) return;
        const participant = room.participants.find((p) => p.clientId === client.clientId);
        if (participant) {
          participant.muted = Boolean(msg.muted);
          broadcastAll({ type: 'state:sync', ...getPublicRoomsSnapshot() });
        }
        return;
      }

      if (type === 'room:chat') {
        const roomId = String(msg.roomId || client.roomId || '');
        const text = String(msg.text || '').trim().slice(0, 500);
        if (!roomId || !text || !rooms.has(roomId)) return;

        const chatMsg: RoomChatMessage = {
          id: `rmsg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          roomId,
          senderClientId: client.clientId,
          senderName: client.displayName,
          text,
          createdAt: new Date().toISOString(),
        };
        const list = roomMessages.get(roomId) || [];
        list.push(chatMsg);
        if (list.length > 100) list.shift();
        roomMessages.set(roomId, list);
        broadcastRoom(roomId, { type: 'room:chat', message: chatMsg });
        return;
      }

      if (type === 'dm:send') {
        const toId = String(msg.toId || '');
        const text = String(msg.text || '').trim().slice(0, 500);
        if (!toId || !text) return;
        const dm: DirectPeerMessage = {
          id: `dm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          fromId: client.clientId,
          fromName: client.displayName,
          toId,
          text,
          createdAt: new Date().toISOString(),
        };
        sendJson(ws, { type: 'dm:message', message: dm });
        const peer = clients.get(toId);
        if (peer && toId !== client.clientId) {
          sendJson(peer.ws, { type: 'dm:message', message: dm });
        }
        return;
      }

      if (type === 'rtc:signal') {
        const targetId = String(msg.targetId || '');
        const target = clients.get(targetId);
        if (!target) return;
        sendJson(target.ws, {
          type: 'rtc:signal',
          fromId: client.clientId,
          signal: msg.signal,
        });
      }
    });

    ws.on('close', () => {
      if (activeClientId) {
        const existing = clients.get(activeClientId);
        if (existing?.roomId) {
          removeParticipantFromRoom(activeClientId, existing.roomId);
        }
        clients.delete(activeClientId);
        broadcastAll({ type: 'state:sync', ...getPublicRoomsSnapshot() });
      }
    });
  });
}
