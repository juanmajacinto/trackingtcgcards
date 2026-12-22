import {
  get,
  limitToLast,
  onValue,
  orderByChild,
  push,
  query,
  ref,
  remove,
  set,
  update,
  type Unsubscribe,
} from 'firebase/database';
import { getDeviceId, getDeviceName } from '../../lib/device';
import { auth, rtdb } from '../../lib/firebase';
import { generatePairingToken, generateRoomCode, stripUndefined } from '../../lib/format';
import {
  askJudgeQuestion,
  explainCardBaseSummary,
  explainCardInMatchContext,
} from '../ai/gemini';
import { getCachedCardSummary, saveCachedCardSummary } from '../tcg/ygoprodeck';
import type {
  AssistantDevice,
  CardData,
  CardUsageStat,
  GamePlayer,
  GameRoom,
  JudgeMessage,
  MatchEvent,
  PersonalMatchResult,
  PlayerSlotKey,
  RoomInvite,
  TcgId,
  TurnPhase,
  UserGameSummary,
  UserProfile,
  UserStats,
} from '../../types/tcg';

function computeElapsedSec(room: GameRoom, now = Date.now()): number {
  if (!room.startedAt) return 0;
  return Math.max(0, Math.floor((now - room.startedAt) / 1000));
}

function computeMyResult(
  room: GameRoom,
  viewerUid: string
): PersonalMatchResult {
  if (room.status !== 'finished') return 'neutral';
  if (room.winner === 'draw') return 'draw';
  if (room.winner === 'p1') {
    if (room.players.p1.uid === viewerUid) return 'win';
    if (room.players.p2?.uid === viewerUid) return 'loss';
  }
  if (room.winner === 'p2') {
    if (room.players.p2?.uid === viewerUid) return 'win';
    if (room.players.p1.uid === viewerUid) return 'loss';
  }
  return 'neutral';
}

function buildSummary(
  room: GameRoom,
  role: 'host' | 'player' | 'assistant',
  viewerUid: string
): UserGameSummary {
  const cardCount = Object.values(room.events || {}).filter((e) => e.kind === 'card').length;
  return stripUndefined({
    gameId: room.id,
    roomCode: room.roomCode,
    name: room.name,
    tcg: room.tcg,
    status: room.status,
    role,
    p1Uid: room.players.p1.uid,
    p2Uid: room.players.p2?.uid ?? null,
    p1Name: room.players.p1.displayName,
    p2Name: room.players.p2?.displayName || 'Práctica Solo',
    p1Score: room.players.p1.score,
    p2Score: room.players.p2?.score ?? room.initialScore,
    winner: room.winner ?? null,
    myResult: computeMyResult(room, viewerUid),
    endReason: room.endReason ?? null,
    cardCount,
    durationSec: room.durationSec ?? null,
    createdAt: room.createdAt,
    endedAt: room.endedAt ?? null,
  });
}

async function syncSummariesForParticipants(room: GameRoom): Promise<void> {
  const tasks: Promise<void>[] = [];
  if (room.players.p1?.uid) {
    tasks.push(
      set(
        ref(rtdb, `userGames/${room.players.p1.uid}/${room.id}`),
        buildSummary(room, 'host', room.players.p1.uid)
      )
    );
  }
  if (room.players.p2?.uid && room.players.p2.uid !== room.players.p1.uid) {
    tasks.push(
      set(
        ref(rtdb, `userGames/${room.players.p2.uid}/${room.id}`),
        buildSummary(room, 'player', room.players.p2.uid)
      )
    );
  }
  if (
    room.assistant?.uid &&
    room.assistant.uid !== room.players.p1.uid &&
    room.assistant.uid !== room.players.p2?.uid
  ) {
    tasks.push(
      set(
        ref(rtdb, `userGames/${room.assistant.uid}/${room.id}`),
        buildSummary(room, 'assistant', room.assistant.uid)
      )
    );
  }
  await Promise.all(tasks);
}

async function updatePlayerStatsAfterMatch(
  room: GameRoom,
  playerUid: string,
  slot: PlayerSlotKey
): Promise<void> {
  const statsRef = ref(rtdb, `userStats/${playerUid}`);
  const snap = await get(statsRef);
  const prev: UserStats = snap.exists()
    ? (snap.val() as UserStats)
    : {
        uid: playerUid,
        totalGames: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        currentStreak: 0,
        bestStreak: 0,
        totalDurationSec: 0,
        winDurationSecSum: 0,
        totalTurns: 0,
        totalCardsPlayed: 0,
        biggestHit: 0,
        cardUsage: {},
        countedGames: {},
        updatedAt: Date.now(),
      };

  // Prevent double-counting the same match
  if (prev.countedGames?.[room.id]) return;

  const myResult = computeMyResult(room, playerUid);
  const durationSec = room.durationSec || 0;
  const turns = room.turnState.turnNumber || 1;
  const allEvents = Object.values(room.events || {});
  const isSolo = !room.players.p2;

  const myCards = allEvents.filter(
    (e) =>
      e.kind === 'card' &&
      e.card &&
      (isSolo || e.playedBySlot === slot)
  );

  // Biggest hit inflicted (or taken in solo test)
  const oppSlot: PlayerSlotKey = slot === 'p1' ? 'p2' : 'p1';
  let maxHit = prev.biggestHit || 0;
  for (const ev of allEvents) {
    if (ev.kind === 'score' && (ev.delta || 0) < 0) {
      if (isSolo || ev.slot === oppSlot) {
        maxHit = Math.max(maxHit, Math.abs(ev.delta || 0));
      }
    }
  }

  const cardUsage: Record<string, CardUsageStat> = { ...(prev.cardUsage || {}) };
  for (const ev of myCards) {
    const c = ev.card!;
    const existing = cardUsage[c.passcode];
    cardUsage[c.passcode] = {
      passcode: c.passcode,
      nameEs: c.nameEs,
      nameEn: c.nameEn,
      type: c.type,
      imageUrl: c.imageUrl,
      officialUrl: c.officialUrl,
      atk: c.atk ?? null,
      def: c.def ?? null,
      count: (existing?.count || 0) + 1,
      lastPlayedAt: ev.timestamp,
    };
  }

  let nextStreak = prev.currentStreak || 0;
  if (myResult === 'win') nextStreak += 1;
  else if (myResult === 'loss') nextStreak = 0;

  const updated: UserStats = {
    uid: playerUid,
    totalGames: (prev.totalGames || 0) + 1,
    wins: (prev.wins || 0) + (myResult === 'win' ? 1 : 0),
    losses: (prev.losses || 0) + (myResult === 'loss' ? 1 : 0),
    draws: (prev.draws || 0) + (myResult === 'draw' ? 1 : 0),
    currentStreak: nextStreak,
    bestStreak: Math.max(prev.bestStreak || 0, nextStreak),
    totalDurationSec: (prev.totalDurationSec || 0) + durationSec,
    winDurationSecSum:
      (prev.winDurationSecSum || 0) + (myResult === 'win' ? durationSec : 0),
    totalTurns: (prev.totalTurns || 0) + turns,
    totalCardsPlayed: (prev.totalCardsPlayed || 0) + myCards.length,
    biggestHit: maxHit,
    cardUsage,
    countedGames: { ...(prev.countedGames || {}), [room.id]: true },
    updatedAt: Date.now(),
  };

  await set(statsRef, stripUndefined(updated));
}

export async function createGameRoom(params: {
  host: UserProfile;
  name: string;
  tcg: TcgId;
  initialScore: number;
  invitedFriendUids: string[];
}): Promise<GameRoom> {
  const { host, name, tcg, initialScore, invitedFriendUids } = params;
  const now = Date.now();
  const gameRef = push(ref(rtdb, 'games'));
  const gameId = gameRef.key!;

  let roomCode = generateRoomCode();
  for (let i = 0; i < 4; i += 1) {
    const check = await get(ref(rtdb, `roomCodes/${roomCode}`));
    if (!check.exists()) break;
    roomCode = generateRoomCode();
  }

  const p1: GamePlayer = {
    uid: host.uid,
    displayName: host.displayName,
    email: host.email,
    photoURL: host.photoURL,
    score: initialScore,
    timeMs: 0,
    joinedAt: now,
  };

  const room: GameRoom = {
    id: gameId,
    roomCode,
    name: name.trim() || `Sala ${roomCode}`,
    tcg,
    initialScore,
    status: 'lobby',
    hostUid: host.uid,
    createdAt: now,
    startedAt: null,
    endedAt: null,
    durationSec: null,
    winner: null,
    endReason: null,
    endedByUid: null,
    endedByRole: null,
    pairingToken: generatePairingToken(),
    players: {
      p1,
      p2: null,
    },
    assistant: null,
    turnState: {
      turnNumber: 0,
      activeSlot: null,
      turnStartedAt: null,
      phase: 'M1',
    },
    events: {},
  };

  const initEventRef = push(ref(rtdb, `games/${gameId}/events`));
  const initEvent: MatchEvent = {
    id: initEventRef.key!,
    kind: 'system',
    timestamp: now,
    matchElapsedSec: 0,
    turnNumber: 0,
    turnOwnerSlot: null,
    text: `Sala "${room.name}" creada por ${host.displayName} (${initialScore} pts iniciales). Podés jugar de a 2 o probar solo con el Asistente.`,
  };
  room.events = { [initEvent.id]: initEvent };

  await Promise.all([
    set(gameRef, stripUndefined(room)),
    set(ref(rtdb, `roomCodes/${roomCode}`), {
      gameId,
      hostUid: host.uid,
      initialScore,
      createdAt: now,
    }),
    set(
      ref(rtdb, `userGames/${host.uid}/${gameId}`),
      buildSummary(room, 'host', host.uid)
    ),
  ]);

  if (invitedFriendUids.length > 0) {
    await Promise.all(
      invitedFriendUids.map((friendUid) => {
        const invite: RoomInvite = {
          gameId,
          roomCode,
          roomName: room.name,
          tcg,
          fromUid: host.uid,
          fromName: host.displayName,
          fromPhoto: host.photoURL,
          createdAt: now,
        };
        return set(ref(rtdb, `roomInvites/${friendUid}/${gameId}`), stripUndefined(invite));
      })
    );
  }

  return room;
}

export async function inviteFriendToRoom(
  room: GameRoom,
  friendUid: string,
  inviter: UserProfile
): Promise<void> {
  const invite: RoomInvite = {
    gameId: room.id,
    roomCode: room.roomCode,
    roomName: room.name,
    tcg: room.tcg,
    fromUid: inviter.uid,
    fromName: inviter.displayName,
    fromPhoto: inviter.photoURL,
    createdAt: Date.now(),
  };
  await set(ref(rtdb, `roomInvites/${friendUid}/${room.id}`), stripUndefined(invite));
}

export interface RoomCodeLookup {
  gameId: string;
  roomCode: string;
  initialScore?: number;
}

export async function findRoomByCode(rawCode: string): Promise<RoomCodeLookup | null> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return null;
  const snap = await get(ref(rtdb, `roomCodes/${code}`));
  if (!snap.exists()) return null;
  const data = snap.val() as { gameId?: string; initialScore?: number };
  if (!data.gameId) return null;
  return {
    gameId: data.gameId,
    roomCode: code,
    initialScore: typeof data.initialScore === 'number' ? data.initialScore : undefined,
  };
}

export async function findGameIdByCode(rawCode: string): Promise<string | null> {
  const info = await findRoomByCode(rawCode);
  return info?.gameId || null;
}

export async function joinRoomAsPlayer(
  gameId: string,
  user: UserProfile,
  options?: { roomCode?: string; initialScoreHint?: number }
): Promise<GameRoom> {
  const gameRef = ref(rtdb, `games/${gameId}`);
  const cleanCode = options?.roomCode?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  // Try reading first: succeeds immediately if user is already p1/p2/assistant or invited
  let existingRoom: GameRoom | null = null;
  try {
    const snap = await get(gameRef);
    if (!snap.exists()) {
      throw new Error('La sala no existe o fue eliminada.');
    }
    existingRoom = snap.val() as GameRoom;
  } catch (err) {
    if (err instanceof Error && err.message.includes('no existe')) {
      throw err;
    }
    // Not yet a participant (expected under strict privacy rules when joining by code)
    existingRoom = null;
  }

  if (existingRoom) {
    if (
      existingRoom.players.p1?.uid === user.uid ||
      existingRoom.players.p2?.uid === user.uid
    ) {
      await remove(ref(rtdb, `roomInvites/${user.uid}/${gameId}`)).catch(() => undefined);
      return existingRoom;
    }
    if (existingRoom.players.p2) {
      if (existingRoom.status === 'finished') {
        return existingRoom;
      }
      throw new Error(
        'La sala ya tiene 2 jugadores completos. Si este celular será el Asistente, usá el QR de Asistente del Host.'
      );
    }
  } else if (!cleanCode) {
    throw new Error('No tenés permiso para acceder a esta sala privada.');
  }

  const now = DateTimeNow();
  const initialScoreUsed = existingRoom?.initialScore ?? options?.initialScoreHint ?? 8000;
  const p2Payload: GamePlayer & { joinCode?: string } = {
    uid: user.uid,
    displayName: user.displayName,
    email: user.email,
    photoURL: user.photoURL,
    score: initialScoreUsed,
    timeMs: 0,
    joinedAt: now,
    ...(cleanCode || existingRoom?.roomCode
      ? { joinCode: cleanCode || existingRoom?.roomCode }
      : {}),
  };

  try {
    await set(ref(rtdb, `games/${gameId}/players/p2`), stripUndefined(p2Payload));
  } catch {
    throw new Error(
      'No se pudo ingresar: la sala ya está completa, fue finalizada o el código no es válido.'
    );
  }

  await remove(ref(rtdb, `roomInvites/${user.uid}/${gameId}`)).catch(() => undefined);

  // Now that players/p2/uid === auth.uid, read full private room
  const afterSnap = await get(gameRef);
  if (!afterSnap.exists()) {
    throw new Error('La sala no existe o fue eliminada.');
  }
  const room = afterSnap.val() as GameRoom;

  // Align P2 score if legacy roomCode didn't include initialScore
  if (room.initialScore !== initialScoreUsed) {
    await update(ref(rtdb, `games/${gameId}/players/p2`), {
      score: room.initialScore,
    });
    if (room.players.p2) {
      room.players.p2.score = room.initialScore;
    }
  }

  const eventRef = push(ref(rtdb, `games/${gameId}/events`));
  const joinEvent: MatchEvent = {
    id: eventRef.key!,
    kind: 'system',
    timestamp: now,
    matchElapsedSec: computeElapsedSec(room, now),
    turnNumber: room.turnState.turnNumber || 0,
    turnOwnerSlot: room.turnState.activeSlot ?? null,
    text: `${user.displayName} se unió a la sala como Jugador 2.`,
  };
  await set(eventRef, stripUndefined(joinEvent));

  const updatedRoom: GameRoom = {
    ...room,
    events: { ...(room.events || {}), [joinEvent.id]: joinEvent },
  };
  await syncSummariesForParticipants(updatedRoom);
  return updatedRoom;
}

function DateTimeNow(): number {
  return Date.now();
}

export async function pairDeviceAsAssistant(params: {
  gameId: string;
  token?: string;
  user: UserProfile;
  platform?: 'web' | 'android' | 'ios';
}): Promise<GameRoom> {
  const { gameId, token, user, platform = 'web' } = params;
  const now = Date.now();
  const assistantPayload: AssistantDevice & { pairedToken?: string } = {
    uid: user.uid,
    displayName: user.displayName,
    email: user.email,
    deviceId: getDeviceId(),
    deviceName: getDeviceName(),
    platform,
    pairedAt: now,
    lastHeartbeatAt: now,
    status: 'ready',
    ...(token ? { pairedToken: token } : {}),
  };

  // Server-side RTDB rules validate hostUid == auth.uid OR pairedToken == pairingToken (and not finished)
  try {
    await set(ref(rtdb, `games/${gameId}/assistant`), stripUndefined(assistantPayload));
  } catch {
    throw new Error(
      'El QR del Asistente expiró, no es válido o la sala ya fue finalizada. Pedile al Host que muestre el QR actualizado.'
    );
  }

  // Now assistant/uid === auth.uid, so reading the private room succeeds
  const snap = await get(ref(rtdb, `games/${gameId}`));
  if (!snap.exists()) {
    throw new Error('No se encontró la sala para vincular el Asistente.');
  }
  const room = snap.val() as GameRoom;

  const eventRef = push(ref(rtdb, `games/${gameId}/events`));
  const ev: MatchEvent = {
    id: eventRef.key!,
    kind: 'system',
    timestamp: now,
    matchElapsedSec: computeElapsedSec(room, now),
    turnNumber: room.turnState.turnNumber || 0,
    turnOwnerSlot: room.turnState.activeSlot ?? null,
    text: `Asistente vinculado (${assistantPayload.deviceName} · ${user.displayName}).`,
  };
  await set(eventRef, stripUndefined(ev));

  const updatedRoom: GameRoom = {
    ...room,
    events: { ...(room.events || {}), [ev.id]: ev },
  };
  await syncSummariesForParticipants(updatedRoom);
  return updatedRoom;
}

export async function rotateAssistantToken(gameId: string): Promise<string> {
  const token = generatePairingToken();
  await update(ref(rtdb, `games/${gameId}`), { pairingToken: token });
  return token;
}

export async function unlinkAssistant(gameId: string): Promise<void> {
  await remove(ref(rtdb, `games/${gameId}/assistant`));
}

export async function sendAssistantHeartbeat(
  gameId: string,
  status: 'ready' | 'scanning' | 'paused'
): Promise<void> {
  try {
    await update(ref(rtdb, `games/${gameId}/assistant`), {
      lastHeartbeatAt: Date.now(),
      status,
    });
  } catch {
    // Non-fatal
  }
}

export async function claimPlayerTurn(
  room: GameRoom,
  slot: PlayerSlotKey,
  allowSoloNextTurn = false
): Promise<void> {
  if (room.status === 'finished') return;
  const targetPlayer = slot === 'p1' ? room.players.p1 : room.players.p2;
  if (!targetPlayer) return;

  const now = Date.now();
  const updates: Record<string, unknown> = {};
  let nextTurnNumber = (room.turnState.turnNumber || 0) + 1;

  if (room.status === 'lobby') {
    updates.status = 'active';
    updates.startedAt = now;
    nextTurnNumber = 1;
  } else if (room.turnState.activeSlot === slot && !allowSoloNextTurn) {
    return;
  } else if (room.turnState.activeSlot && room.turnState.turnStartedAt) {
    const prevSlot = room.turnState.activeSlot;
    const prevPlayer = prevSlot === 'p1' ? room.players.p1 : room.players.p2;
    if (prevPlayer) {
      const deltaMs = Math.max(0, now - room.turnState.turnStartedAt);
      updates[`players/${prevSlot}/timeMs`] = (prevPlayer.timeMs || 0) + deltaMs;
    }
  }

  updates['turnState/turnNumber'] = nextTurnNumber;
  updates['turnState/activeSlot'] = slot;
  updates['turnState/turnStartedAt'] = now;
  updates['turnState/phase'] = 'M1';

  await update(ref(rtdb, `games/${room.id}`), updates);

  const startedAt = room.startedAt || now;
  const elapsedSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const eventRef = push(ref(rtdb, `games/${room.id}/events`));
  const turnEvent: MatchEvent = {
    id: eventRef.key!,
    kind: 'turn',
    timestamp: now,
    matchElapsedSec: elapsedSec,
    turnNumber: nextTurnNumber,
    turnOwnerSlot: slot,
    slot,
    playerName: targetPlayer.displayName,
  };
  await set(eventRef, stripUndefined(turnEvent));

  if (room.status === 'lobby') {
    await syncSummariesForParticipants({ ...room, status: 'active', startedAt: now });
  }
}

export async function setTurnPhase(gameId: string, phase: TurnPhase): Promise<void> {
  await update(ref(rtdb, `games/${gameId}/turnState`), { phase });
}

export async function adjustPlayerScore(params: {
  room: GameRoom;
  slot: PlayerSlotKey;
  delta: number;
  changedByUid: string;
}): Promise<void> {
  const { room, slot, delta, changedByUid } = params;
  if (room.status === 'finished' || delta === 0) return;

  const player = slot === 'p1' ? room.players.p1 : room.players.p2;
  if (!player) return;

  const now = Date.now();
  const previousScore = player.score;
  const newScore = Math.max(0, previousScore + delta);

  const updates: Record<string, unknown> = {
    [`players/${slot}/score`]: newScore,
  };
  if (room.status === 'lobby') {
    updates.status = 'active';
    updates.startedAt = now;
    updates['turnState/turnNumber'] = 1;
    updates['turnState/activeSlot'] = 'p1';
    updates['turnState/turnStartedAt'] = now;
  }

  await update(ref(rtdb, `games/${room.id}`), updates);

  const startedAt = room.startedAt || now;
  const eventRef = push(ref(rtdb, `games/${room.id}/events`));
  const scoreEvent: MatchEvent = {
    id: eventRef.key!,
    kind: 'score',
    timestamp: now,
    matchElapsedSec: Math.max(0, Math.floor((now - startedAt) / 1000)),
    turnNumber: room.turnState.turnNumber || 1,
    turnOwnerSlot: room.turnState.activeSlot ?? 'p1',
    slot,
    playerName: player.displayName,
    delta,
    previousScore,
    newScore,
    changedByUid,
  };
  await set(eventRef, stripUndefined(scoreEvent));

  const nextRoom: GameRoom = {
    ...room,
    status: room.status === 'lobby' ? 'active' : room.status,
    startedAt: startedAt ?? room.startedAt,
    players: {
      ...room.players,
      [slot]: { ...player, score: newScore },
    },
    events: { ...(room.events || {}), [scoreEvent.id]: scoreEvent },
  };

  // AUTO-FINISH when a player's score hits 0!
  if (newScore === 0) {
    const autoWinner: PlayerSlotKey | null =
      slot === 'p1'
        ? room.players.p2
          ? 'p2'
          : null
        : 'p1';

    await finishGameRoom({
      room: nextRoom,
      endedByUid: changedByUid,
      endedByRole: 'system',
      winner: autoWinner,
      endReason: autoWinner
        ? `LP de ${player.displayName} llegó a 0 — Victoria automática`
        : 'LP llegó a 0 (Práctica solo)',
    });
    return;
  }

  await syncSummariesForParticipants(nextRoom);
}

export async function abandonAndSurrenderMatch(
  room: GameRoom,
  user: UserProfile
): Promise<void> {
  if (room.status === 'finished') return;
  const isP1 = room.players.p1.uid === user.uid;
  const isP2 = room.players.p2?.uid === user.uid;
  const winner: PlayerSlotKey | null = isP1
    ? room.players.p2
      ? 'p2'
      : null
    : isP2
    ? 'p1'
    : null;

  await finishGameRoom({
    room,
    endedByUid: user.uid,
    endedByRole: isP1 ? 'host' : 'player',
    winner,
    endReason: winner
      ? `Abandono / Rendición de ${user.displayName}`
      : 'Práctica solo finalizada',
  });
}

export async function logCardPlay(params: {
  room: GameRoom;
  card: CardData;
  source: 'scanner' | 'voice' | 'manual';
  confidence?: 'high' | 'medium' | 'low';
  explicitSlot?: PlayerSlotKey | 'unknown';
}): Promise<string> {
  const { room, card, source, confidence = 'high', explicitSlot } = params;
  const now = Date.now();

  let startedAt = room.startedAt || null;
  let turnNumber = room.turnState.turnNumber || 0;
  let activeSlot = room.turnState.activeSlot || null;

  if (room.status === 'lobby') {
    startedAt = now;
    turnNumber = 1;
    activeSlot = 'p1';
    await update(ref(rtdb, `games/${room.id}`), {
      status: 'active',
      startedAt: now,
      'turnState/turnNumber': 1,
      'turnState/activeSlot': 'p1',
      'turnState/turnStartedAt': now,
    });
  }

  const canonicalCard: CardData = {
    ...card,
    nameEs: card.nameEn || card.nameEs,
  };
  const cachedSummary =
    canonicalCard.aiSummaryEs?.trim() ||
    (await getCachedCardSummary(canonicalCard.passcode));

  const playedBySlot: PlayerSlotKey | 'unknown' =
    explicitSlot ?? activeSlot ?? 'p1';

  const eventRef = push(ref(rtdb, `games/${room.id}/events`));
  const eventId = eventRef.key!;
  const event: MatchEvent = {
    id: eventId,
    kind: 'card',
    timestamp: now,
    matchElapsedSec: startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0,
    turnNumber: turnNumber || 1,
    turnOwnerSlot: activeSlot,
    playedBySlot,
    source,
    card: canonicalCard,
    aiStatus: cachedSummary ? 'ready' : 'pending',
    aiExplanationEs: cachedSummary || '',
    confidence,
    corrected: false,
  };

  await set(eventRef, stripUndefined(event));

  const nextEvents = { ...(room.events || {}), [eventId]: event };
  const nextRoom: GameRoom = {
    ...room,
    status: room.status === 'lobby' ? 'active' : room.status,
    startedAt: startedAt ?? room.startedAt,
    turnState: {
      ...room.turnState,
      turnNumber: turnNumber || 1,
      activeSlot,
    },
    events: nextEvents,
  };
  void syncSummariesForParticipants(nextRoom);

  // Only call Gemini if this card's base Spanish summary isn't already in cardCache!
  if (!cachedSummary) {
    void (async () => {
      try {
        const summary = await explainCardBaseSummary(canonicalCard);
        await saveCachedCardSummary(canonicalCard, summary);
        await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
          aiExplanationEs: summary,
          aiStatus: 'ready',
        });
      } catch (err) {
        const assistantAlive =
          Boolean(room.assistant) &&
          Date.now() - (room.assistant?.lastHeartbeatAt || 0) < 45_000;
        if (assistantAlive) {
          // Delegate to the connected Android Assistant APK (which holds a verified Play Integrity/Debug token)
          await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
            aiStatus: 'pending',
            aiRetryRequestedAt: Date.now(),
          });
          return;
        }
        const msg = err instanceof Error ? err.message : 'Error al generar explicación';
        await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
          aiExplanationEs: `No se pudo generar explicación automática (${msg}). Podés leer el texto oficial abajo o tocar REINTENTAR.`,
          aiStatus: 'error',
        });
      }
    })();
  }

  return eventId;
}

export async function updateCardPlayedBy(
  gameId: string,
  eventId: string,
  slot: PlayerSlotKey | 'unknown'
): Promise<void> {
  await update(ref(rtdb, `games/${gameId}/events/${eventId}`), {
    playedBySlot: slot,
  });
}

export async function correctCardInEvent(
  room: GameRoom,
  eventId: string,
  newCard: CardData
): Promise<void> {
  const canonical: CardData = { ...newCard, nameEs: newCard.nameEn || newCard.nameEs };
  const cachedSummary =
    canonical.aiSummaryEs?.trim() || (await getCachedCardSummary(canonical.passcode));

  await update(ref(rtdb, `games/${room.id}/events/${eventId}`), stripUndefined({
    card: canonical,
    corrected: true,
    aiStatus: cachedSummary ? 'ready' : 'pending',
    aiExplanationEs: cachedSummary || '',
    aiContextEs: null,
    aiContextStatus: 'idle',
  }));

  if (cachedSummary) return;

  try {
    const explanation = await explainCardBaseSummary(canonical);
    await saveCachedCardSummary(canonical, explanation);
    await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
      aiExplanationEs: explanation,
      aiStatus: 'ready',
    });
  } catch {
    await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
      aiStatus: 'error',
    });
  }
}

export async function retryCardExplanation(
  room: GameRoom,
  eventId: string
): Promise<void> {
  const ev = room.events?.[eventId];
  if (!ev?.card) return;
  const canonical: CardData = { ...ev.card, nameEs: ev.card.nameEn || ev.card.nameEs };

  // 1. Check shared cardCache first (0 Gemini calls, instant even if Web App Check fails!)
  const cachedSummary = await getCachedCardSummary(canonical.passcode);
  if (cachedSummary) {
    await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
      aiExplanationEs: cachedSummary,
      aiStatus: 'ready',
      aiRetryRequestedAt: null,
    });
    return;
  }

  await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
    aiStatus: 'pending',
    aiExplanationEs: '',
    aiRetryRequestedAt: Date.now(),
  });
  try {
    const explanation = await explainCardBaseSummary(canonical);
    await saveCachedCardSummary(canonical, explanation);
    await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
      aiExplanationEs: explanation,
      aiStatus: 'ready',
      aiRetryRequestedAt: null,
    });
  } catch (err) {
    const assistantAlive =
      Boolean(room.assistant) &&
      Date.now() - (room.assistant?.lastHeartbeatAt || 0) < 45_000;
    if (assistantAlive) {
      // Keep pending briefly so the paired Android Assistant relays & fulfills it!
      return;
    }
    const msg = err instanceof Error ? err.message : 'Error al generar explicación';
    await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
      aiExplanationEs: `No se pudo generar explicación automática (${msg}). Podés leer el texto oficial abajo o preguntar al Juez IA.`,
      aiStatus: 'error',
    });
  }
}

export async function analyzeCardInMatchContext(
  room: GameRoom,
  eventId: string
): Promise<void> {
  const ev = room.events?.[eventId];
  if (!ev?.card) return;
  await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
    aiContextStatus: 'pending',
  });
  try {
    const analysis = await explainCardInMatchContext(ev.card, room);
    await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
      aiContextEs: analysis,
      aiContextStatus: 'ready',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error analizando contexto';
    await update(ref(rtdb, `games/${room.id}/events/${eventId}`), {
      aiContextEs: `No se pudo analizar el contexto del duelo (${msg}).`,
      aiContextStatus: 'error',
    });
  }
}

export async function deleteMatchEvent(gameId: string, eventId: string): Promise<void> {
  await remove(ref(rtdb, `games/${gameId}/events/${eventId}`));
}

export async function askJudgeOnEvent(params: {
  room: GameRoom;
  event: MatchEvent;
  user: UserProfile;
  question: string;
}): Promise<void> {
  const { room, event, user, question } = params;
  const trimmed = question.trim();
  if (!trimmed) return;

  const basePath = `games/${room.id}/events/${event.id}/judgeMessages`;
  const userMsgRef = push(ref(rtdb, basePath));
  const userMsg: JudgeMessage = {
    id: userMsgRef.key!,
    role: 'user',
    authorUid: user.uid,
    authorName: user.displayName,
    text: trimmed,
    timestamp: Date.now(),
  };
  await set(userMsgRef, stripUndefined(userMsg));

  const answer = await askJudgeQuestion({
    room,
    targetEvent: event,
    question: trimmed,
  });

  const judgeMsgRef = push(ref(rtdb, basePath));
  const judgeMsg: JudgeMessage = {
    id: judgeMsgRef.key!,
    role: 'judge',
    text: answer,
    timestamp: Date.now(),
  };
  await set(judgeMsgRef, stripUndefined(judgeMsg));
}

export async function finishGameRoom(params: {
  room: GameRoom;
  endedByUid: string;
  endedByRole: 'host' | 'assistant' | 'player' | 'system';
  winner: PlayerSlotKey | 'draw' | null;
  endReason: string;
}): Promise<void> {
  const { room, endedByUid, endedByRole, winner, endReason } = params;
  const now = Date.now();
  const durationSec = room.startedAt
    ? Math.max(0, Math.floor((now - room.startedAt) / 1000))
    : 0;

  const updates: Record<string, unknown> = {
    status: 'finished',
    endedAt: now,
    durationSec,
    winner: winner ?? null,
    endReason: endReason || 'Partida finalizada',
    endedByUid,
    endedByRole,
    'turnState/turnStartedAt': null,
  };

  if (room.turnState.activeSlot && room.turnState.turnStartedAt) {
    const prevSlot = room.turnState.activeSlot;
    const prevPlayer = prevSlot === 'p1' ? room.players.p1 : room.players.p2;
    if (prevPlayer) {
      const deltaMs = Math.max(0, now - room.turnState.turnStartedAt);
      updates[`players/${prevSlot}/timeMs`] = (prevPlayer.timeMs || 0) + deltaMs;
    }
  }

  await update(ref(rtdb, `games/${room.id}`), updates);

  const winnerLabel =
    winner === 'p1'
      ? `Ganador: ${room.players.p1.displayName}`
      : winner === 'p2' && room.players.p2
      ? `Ganador: ${room.players.p2.displayName}`
      : winner === 'draw'
      ? 'Empate'
      : 'Sin ganador definido';

  const eventRef = push(ref(rtdb, `games/${room.id}/events`));
  const finEvent: MatchEvent = {
    id: eventRef.key!,
    kind: 'system',
    timestamp: now,
    matchElapsedSec: durationSec,
    turnNumber: room.turnState.turnNumber || 1,
    turnOwnerSlot: room.turnState.activeSlot ?? null,
    text: `Sala finalizada · ${winnerLabel} (${endReason}).`,
  };
  await set(eventRef, stripUndefined(finEvent));

  const finishedRoom: GameRoom = {
    ...room,
    status: 'finished',
    endedAt: now,
    durationSec,
    winner,
    endReason,
    endedByUid,
    endedByRole,
  };

  await syncSummariesForParticipants(finishedRoom);

  // Under strict per-user privacy rules, each user updates ONLY their own userStats/$uid.
  // The other player's stats auto-sync privately via syncMyPendingStats() when they view their account.
  const myUid = auth.currentUser?.uid;
  if (myUid === finishedRoom.players.p1.uid) {
    await updatePlayerStatsAfterMatch(finishedRoom, myUid, 'p1').catch(() => undefined);
  } else if (myUid && myUid === finishedRoom.players.p2?.uid) {
    await updatePlayerStatsAfterMatch(finishedRoom, myUid, 'p2').catch(() => undefined);
  }
}

export async function syncMyPendingStats(
  myUid: string,
  games: UserGameSummary[],
  currentStats: UserStats | null
): Promise<void> {
  const uncounted = games
    .filter(
      (g) =>
        g.status === 'finished' &&
        (g.role === 'host' || g.role === 'player') &&
        !currentStats?.countedGames?.[g.gameId]
    )
    .slice(0, 10);

  for (const summary of uncounted) {
    try {
      const room = await fetchGameRoomOnce(summary.gameId);
      if (!room || room.status !== 'finished') continue;
      const slot: PlayerSlotKey | null =
        room.players.p1?.uid === myUid
          ? 'p1'
          : room.players.p2?.uid === myUid
          ? 'p2'
          : null;
      if (slot) {
        await updatePlayerStatsAfterMatch(room, myUid, slot);
      }
    } catch {
      // Skip if inaccessible or offline
    }
  }
}

/**
 * Escalabilidad futura para jugadores con cientos de partidas:
 * - Actualmente `null` => carga TODAS las partidas del jugador ordenadas por `createdAt`.
 * - En el futuro basta cambiarlo a ej. `50` (y paginar con `endBefore(oldestCreatedAt)`).
 */
export const USER_GAMES_DEFAULT_LIMIT: number | null = null;

export function subscribeGameRoom(
  gameId: string,
  cb: (room: GameRoom | null) => void
): Unsubscribe {
  return onValue(ref(rtdb, `games/${gameId}`), (snap) => {
    if (!snap.exists()) {
      cb(null);
      return;
    }
    cb(snap.val() as GameRoom);
  });
}

export async function fetchGameRoomOnce(gameId: string): Promise<GameRoom | null> {
  const snap = await get(ref(rtdb, `games/${gameId}`));
  if (!snap.exists()) return null;
  return snap.val() as GameRoom;
}

function buildUserGamesQuery(uid: string, limit: number | null) {
  const base = ref(rtdb, `userGames/${uid}`);
  if (limit != null && limit > 0) {
    return query(base, orderByChild('createdAt'), limitToLast(limit));
  }
  return query(base, orderByChild('createdAt'));
}

export function subscribeUserGames(
  uid: string,
  cb: (games: UserGameSummary[]) => void,
  limit: number | null = USER_GAMES_DEFAULT_LIMIT
): Unsubscribe {
  return onValue(buildUserGamesQuery(uid, limit), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const list = Object.values(snap.val() as Record<string, UserGameSummary>).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    cb(list);
  });
}

export async function fetchUserGamesOnce(
  uid: string,
  limit: number | null = USER_GAMES_DEFAULT_LIMIT
): Promise<UserGameSummary[]> {
  const snap = await get(buildUserGamesQuery(uid, limit));
  if (!snap.exists()) return [];
  return Object.values(snap.val() as Record<string, UserGameSummary>).sort(
    (a, b) => b.createdAt - a.createdAt
  );
}

export function subscribeUserStats(
  uid: string,
  cb: (stats: UserStats | null) => void
): Unsubscribe {
  return onValue(ref(rtdb, `userStats/${uid}`), (snap) => {
    if (!snap.exists()) {
      cb(null);
      return;
    }
    cb(snap.val() as UserStats);
  });
}

export async function fetchUserStatsOnce(uid: string): Promise<UserStats | null> {
  const snap = await get(ref(rtdb, `userStats/${uid}`));
  if (!snap.exists()) return null;
  return snap.val() as UserStats;
}
