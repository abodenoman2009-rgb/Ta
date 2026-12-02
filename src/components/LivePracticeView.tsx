import { useEffect, useRef, useState } from 'react';
import {
  Flag,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Plus,
  Send,
  UserPlus,
  Users,
} from 'lucide-react';
import { CEFR_LEVELS } from '../domain/curriculum';
import { UI_COPY } from '../domain/i18n';
import type {
  CefrLevel,
  DirectPeerMessage,
  PracticeRoom,
  RoomChatMessage,
  UiLanguage,
  UserProfile,
} from '../domain/types';

interface LivePracticeViewProps {
  lang: UiLanguage;
  profile: UserProfile;
  onReportTarget: (targetType: 'user', targetId: string, reason: string) => void;
}

interface OnlinePeer {
  clientId: string;
  displayName: string;
  level: CefrLevel;
  roomId: string | null;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function LivePracticeView({ lang, profile, onReportTarget }: LivePracticeViewProps) {
  const t = UI_COPY[lang];
  const clientIdRef = useRef<string>(`peer_${profile.uid.slice(0, 8)}_${Math.random().toString(36).slice(2, 6)}`);
  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioContainerRef = useRef<HTMLDivElement | null>(null);

  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [rooms, setRooms] = useState<PracticeRoom[]>([]);
  const [onlinePeers, setOnlinePeers] = useState<OnlinePeer[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [roomMessages, setRoomMessages] = useState<RoomChatMessage[]>([]);
  const [roomChatInput, setRoomChatInput] = useState('');
  const [muted, setMuted] = useState(false);
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  // Create room inputs
  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [newRoomTopic, setNewRoomTopic] = useState('');
  const [newRoomLevel, setNewRoomLevel] = useState<CefrLevel>(profile.level);

  // Friends, DM & Blocking
  const [peerSearch, setPeerSearch] = useState('');
  const [friends, setFriends] = useState<string[]>([]);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [dmTarget, setDmTarget] = useState<OnlinePeer | null>(null);
  const [dmMessages, setDmMessages] = useState<DirectPeerMessage[]>([]);
  const [dmInput, setDmInput] = useState('');

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsStatus('connected');
      ws.send(
        JSON.stringify({
          type: 'presence:hello',
          clientId: clientIdRef.current,
          displayName: profile.displayName,
          level: profile.level,
        })
      );
    };

    ws.onmessage = async (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'state:sync') {
          setRooms(msg.rooms || []);
          setOnlinePeers(msg.onlinePeers || []);
        } else if (msg.type === 'room:joined') {
          setActiveRoomId(msg.roomId);
          setRoomMessages(msg.messages || []);
        } else if (msg.type === 'room:chat' && msg.message) {
          setRoomMessages((prev) =>
            prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message]
          );
        } else if (msg.type === 'dm:message' && msg.message) {
          setDmMessages((prev) =>
            prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message]
          );
        } else if (msg.type === 'rtc:peer-joined' && msg.clientId) {
          await initiatePeerCall(msg.clientId);
        } else if (msg.type === 'rtc:peer-left' && msg.clientId) {
          closePeerConnection(msg.clientId);
        } else if (msg.type === 'rtc:signal' && msg.fromId && msg.signal) {
          await handleRtcSignal(msg.fromId, msg.signal);
        }
      } catch {
        // ignore malformed packets
      }
    };

    ws.onclose = () => {
      setWsStatus('disconnected');
    };

    return () => {
      cleanupAllRtc();
      ws.close();
    };
  }, [profile.displayName, profile.level]);

  function sendWs(payload: unknown) {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }

  function closePeerConnection(peerId: string) {
    const pc = peerConnsRef.current.get(peerId);
    if (pc) {
      pc.close();
      peerConnsRef.current.delete(peerId);
    }
    const el = document.getElementById(`rtc_audio_${peerId}`);
    if (el) el.remove();
  }

  function cleanupAllRtc() {
    for (const peerId of peerConnsRef.current.keys()) {
      closePeerConnection(peerId);
    }
    localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    localStreamRef.current = null;
    setVoiceConnected(false);
  }

  async function ensureLocalMic(): Promise<MediaStream | null> {
    if (localStreamRef.current) return localStreamRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceNotice(lang === 'ar' ? 'المتصفح لا يدعم مكالمات الميكروفون؛ المحادثة النصية متاحة.' : 'Voice mic unsupported in this browser; live text chat remains active.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      setVoiceConnected(true);
      setVoiceNotice(null);
      return stream;
    } catch {
      setVoiceNotice(lang === 'ar' ? 'تعذر تشغيل الميكروفون؛ يمكنك المشاركة عبر الدردشة الفورية.' : 'Microphone unavailable; you can still participate via live room chat.');
      return null;
    }
  }

  function createPeerConnection(peerId: string, stream: MediaStream | null): RTCPeerConnection {
    const existing = peerConnsRef.current.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(ICE_CONFIG);
    if (stream) {
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }
    }
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendWs({ type: 'rtc:signal', targetId: peerId, signal: { candidate: ev.candidate } });
      }
    };
    pc.ontrack = (ev) => {
      const container = audioContainerRef.current;
      if (!container) return;
      let audio = document.getElementById(`rtc_audio_${peerId}`) as HTMLAudioElement | null;
      if (!audio) {
        audio = document.createElement('audio');
        audio.id = `rtc_audio_${peerId}`;
        audio.autoplay = true;
        container.appendChild(audio);
      }
      audio.srcObject = ev.streams[0];
    };
    peerConnsRef.current.set(peerId, pc);
    return pc;
  }

  async function initiatePeerCall(peerId: string) {
    if (!voiceConnected && !localStreamRef.current) return;
    const stream = localStreamRef.current;
    const pc = createPeerConnection(peerId, stream);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sendWs({ type: 'rtc:signal', targetId: peerId, signal: { sdp: offer } });
  }

  async function handleRtcSignal(fromId: string, signal: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    const stream = localStreamRef.current;
    const pc = createPeerConnection(fromId, stream);
    if (signal.sdp) {
      await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      if (signal.sdp.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWs({ type: 'rtc:signal', targetId: fromId, signal: { sdp: answer } });
      }
    } else if (signal.candidate) {
      await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!newRoomTitle.trim()) return;
    sendWs({
      type: 'room:create',
      title: newRoomTitle.trim(),
      topic: newRoomTopic.trim() || 'Open English Speaking',
      level: newRoomLevel,
    });
    setNewRoomTitle('');
    setNewRoomTopic('');
  }

  async function handleEnableVoiceInRoom() {
    const stream = await ensureLocalMic();
    if (!stream || !activeRoom) return;
    for (const p of activeRoom.participants) {
      if (p.clientId !== clientIdRef.current) {
        await initiatePeerCall(p.clientId);
      }
    }
  }

  function handleToggleMute() {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((tr) => {
      tr.enabled = !next;
    });
    sendWs({ type: 'room:mute', muted: next });
  }

  function handleLeaveRoom() {
    cleanupAllRtc();
    sendWs({ type: 'room:leave' });
    setActiveRoomId(null);
    setRoomMessages([]);
  }

  const activeRoom = rooms.find((r) => r.id === activeRoomId) || null;
  const visiblePeers = onlinePeers.filter(
    (p) =>
      p.clientId !== clientIdRef.current &&
      !blockedIds.includes(p.clientId) &&
      p.displayName.toLowerCase().includes(peerSearch.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div ref={audioContainerRef} className="hidden" aria-hidden="true" />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{t.practiceTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {lang === 'ar'
              ? 'غرف صوتية حتى 8 متعلمين، ومحادثات فورية عبر WebSocket وWebRTC.'
              : 'Live voice & text practice rooms for up to 8 learners powered by WebSockets and WebRTC.'}
          </p>
        </div>
        <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
          {wsStatus === 'connected' ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>{onlinePeers.length} {lang === 'ar' ? 'متصل الآن' : 'online'}</span>
            </span>
          ) : (
            <span>{wsStatus}</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Rooms Lobby & Active Room */}
        <section className="lg:col-span-8 space-y-6">
          {activeRoom ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-xs font-mono-tabular text-teal-700 dark:text-teal-400">
                    {activeRoom.level} · {activeRoom.participants.length}/{activeRoom.maxParticipants} {lang === 'ar' ? 'مشاركين' : 'learners'}
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">{activeRoom.title}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!voiceConnected ? (
                    <button
                      type="button"
                      onClick={handleEnableVoiceInRoom}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تفعيل الصوت (WebRTC)' : 'Join Voice (WebRTC)'}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                      >
                        {muted ? <MicOff className="w-3.5 h-3.5 text-rose-500" /> : <Mic className="w-3.5 h-3.5 text-emerald-600" />}
                        <span>{muted ? (lang === 'ar' ? 'إلغاء الكتم' : 'Unmute') : (lang === 'ar' ? 'كتم' : 'Mute')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={cleanupAllRtc}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-amber-600 text-white rounded-lg"
                      >
                        <PhoneOff className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'فصل الصوت' : 'Drop Audio'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handleLeaveRoom}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'مغادرة' : 'Leave'}</span>
                  </button>
                </div>
              </div>

              {voiceNotice && (
                <p className="text-xs text-amber-700 dark:text-amber-400">{voiceNotice}</p>
              )}

              {/* Participants Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {activeRoom.participants.map((p) => (
                  <div
                    key={p.clientId}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                  >
                    <div className="truncate">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {p.displayName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-slate-500">{p.level}</div>
                    </div>
                    {p.muted ? <MicOff className="w-3.5 h-3.5 text-rose-500 shrink-0" /> : <Mic className="w-3.5 h-3.5 text-teal-600 shrink-0" />}
                  </div>
                ))}
              </div>

              {/* Room Live Chat */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="h-64 overflow-y-auto p-4 space-y-2.5 bg-slate-50/50 dark:bg-slate-950/40">
                  {roomMessages.map((m) => (
                    <div key={m.id} className="text-sm">
                      <span className="font-semibold text-teal-700 dark:text-teal-400 me-2">{m.senderName}:</span>
                      <span className="text-slate-800 dark:text-slate-200">{m.text}</span>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!roomChatInput.trim()) return;
                    sendWs({ type: 'room:chat', roomId: activeRoom.id, text: roomChatInput.trim() });
                    setRoomChatInput('');
                  }}
                  className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex gap-2"
                >
                  <input
                    type="text"
                    value={roomChatInput}
                    onChange={(e) => setRoomChatInput(e.target.value)}
                    placeholder={lang === 'ar' ? 'اكتب رسالة داخل الغرفة...' : 'Send a message to the room...'}
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <>
              {/* Create Room Form */}
              <form
                onSubmit={handleCreateRoom}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
              >
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t.createRoom}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <input
                    type="text"
                    required
                    value={newRoomTitle}
                    onChange={(e) => setNewRoomTitle(e.target.value)}
                    placeholder={lang === 'ar' ? 'عنوان الغرفة (مثلاً: ممارسة التحدث A2)' : 'Room title (e.g. Daily Speaking Practice)'}
                    className="sm:col-span-5 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={newRoomTopic}
                    onChange={(e) => setNewRoomTopic(e.target.value)}
                    placeholder={lang === 'ar' ? 'الموضوع' : 'Topic'}
                    className="sm:col-span-3 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={newRoomLevel}
                    onChange={(e) => setNewRoomLevel(e.target.value as CefrLevel)}
                    className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {CEFR_LEVELS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.code}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'إنشاء' : 'Create'}</span>
                  </button>
                </div>
              </form>

              {/* Active Rooms List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {rooms.map((room) => (
                  <div
                    key={room.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {room.level} · {room.participants.length}/{room.maxParticipants} {lang === 'ar' ? 'متعلمين' : 'learners'}
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                        {room.title}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{room.topic}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => sendWs({ type: 'room:join', roomId: room.id })}
                      className="w-full py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                    >
                      {lang === 'ar' ? 'انضمام للغرفة' : 'Join Room'}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Online Learners, Friends & 1-on-1 Direct Chat */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-600" />
                <span>{lang === 'ar' ? 'المتعلمون المتصلون' : 'Online Learners'}</span>
              </h2>
              <span className="text-xs font-mono-tabular text-slate-500">{visiblePeers.length}</span>
            </div>

            <input
              type="search"
              value={peerSearch}
              onChange={(e) => setPeerSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'ابحث عن متعلم...' : 'Search learners...'}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />

            {visiblePeers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                {lang === 'ar'
                  ? 'افتح تبويبًا ثانيًا أو ادعُ متعلمًا آخر للتجربة المباشرة.'
                  : 'Open a second browser tab or invite another learner to test 1-on-1 chat live.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {visiblePeers.map((peer) => (
                  <div key={peer.clientId} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {peer.displayName}
                      </div>
                      <div className="text-xs text-slate-500 font-mono-tabular">
                        {peer.level} {friends.includes(peer.clientId) ? `· ${lang === 'ar' ? 'صديق' : 'Friend'}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Add friend ${peer.displayName}`}
                        onClick={() =>
                          setFriends((prev) =>
                            prev.includes(peer.clientId) ? prev : [...prev, peer.clientId]
                          )
                        }
                        className="p-1.5 text-slate-500 hover:text-teal-700"
                      >
                        <UserPlus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Message ${peer.displayName}`}
                        onClick={() => setDmTarget(peer)}
                        className="p-1.5 text-slate-500 hover:text-teal-700"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Report ${peer.displayName}`}
                        onClick={() => {
                          onReportTarget('user', peer.clientId, 'Inappropriate room behavior');
                          setBlockedIds((b) => [...b, peer.clientId]);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {dmTarget && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>{dmTarget.displayName}</span>
                <button type="button" onClick={() => setDmTarget(null)} className="text-slate-400">
                  ×
                </button>
              </div>
              <div className="h-36 overflow-y-auto space-y-1.5 text-xs bg-slate-50 dark:bg-slate-950/50 p-2.5 rounded-lg">
                {dmMessages
                  .filter(
                    (m) =>
                      (m.fromId === dmTarget.clientId && m.toId === clientIdRef.current) ||
                      (m.fromId === clientIdRef.current && m.toId === dmTarget.clientId)
                  )
                  .map((m) => (
                    <div key={m.id}>
                      <span className="font-semibold me-1">{m.fromName}:</span>
                      <span>{m.text}</span>
                    </div>
                  ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!dmInput.trim()) return;
                  sendWs({ type: 'dm:send', toId: dmTarget.clientId, text: dmInput.trim() });
                  setDmInput('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={dmInput}
                  onChange={(e) => setDmInput(e.target.value)}
                  placeholder={lang === 'ar' ? 'رسالة خاصة...' : 'Direct message...'}
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg"
                >
                  {t.sendMessage}
                </button>
              </form>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
