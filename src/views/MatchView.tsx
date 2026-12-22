import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Flag,
  Gavel,
  Loader2,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Trophy,
  Unlink,
  UserPlus,
  X,
} from 'lucide-react';
import { AbandonMatchModal } from '../components/AbandonMatchModal';
import { CardDetailModal } from '../components/CardDetailModal';
import { FinishGameModal } from '../components/FinishGameModal';
import { ManualCardModal } from '../components/ManualCardModal';
import { PullToRefresh } from '../components/PullToRefresh';
import { QrCodeCard } from '../components/QrCodeCard';
import { ScoreControlBar } from '../components/ScoreControlBar';
import { TurnClockBar } from '../components/TurnClockBar';
import { formatMatchMinute, formatSeconds } from '../lib/format';
import { buildJoinRoomUrl, buildPairAssistantUrl } from '../lib/qr';
import {
  abandonAndSurrenderMatch,
  adjustPlayerScore,
  analyzeCardInMatchContext,
  askJudgeOnEvent,
  claimPlayerTurn,
  correctCardInEvent,
  deleteMatchEvent,
  fetchGameRoomOnce,
  finishGameRoom,
  inviteFriendToRoom,
  logCardPlay,
  retryCardExplanation,
  rotateAssistantToken,
  setTurnPhase,
  subscribeGameRoom,
  unlinkAssistant,
  updateCardPlayedBy,
} from '../services/db/games';
import { TCG_CATALOG } from '../services/tcg/registry';
import type {
  CardData,
  FriendRecord,
  GameRoom,
  MatchEvent,
  PlayerSlotKey,
  UserProfile,
} from '../types/tcg';

interface MatchViewProps {
  gameId: string;
  profile: UserProfile;
  friends: FriendRecord[];
  onBack: () => void;
  onSwitchToAssistant: () => Promise<void>;
}

export function MatchView({
  gameId,
  profile,
  friends,
  onBack,
  onSwitchToAssistant,
}: MatchViewProps) {
  const [room, setRoom] = useState<GameRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [refreshingBtn, setRefreshingBtn] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<'all' | 'cards' | 'score'>('all');
  const [playerFilter, setPlayerFilter] = useState<'all' | 'p1' | 'p2'>('all');
  const [newestFirst, setNewestFirst] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrTab, setQrTab] = useState<'assistant' | 'player'>('assistant');
  const [showFinish, setShowFinish] = useState(false);
  const [showAbandon, setShowAbandon] = useState(false);
  const [invitedSet, setInvitedSet] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeGameRoom(gameId, (data) => {
      setRoom(data);
      setLoading(false);
    });
    return () => unsub();
  }, [gameId, refreshTick]);

  const handleRefreshRoom = async () => {
    setRefreshingBtn(true);
    try {
      const fresh = await fetchGameRoomOnce(gameId);
      if (fresh) setRoom(fresh);
      setRefreshTick((n) => n + 1);
    } finally {
      setRefreshingBtn(false);
    }
  };

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (room?.status !== 'active') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [room?.status]);

  const events = useMemo(() => {
    if (!room?.events) return [];
    let list = Object.values(room.events).sort((a, b) =>
      newestFirst ? b.timestamp - a.timestamp : a.timestamp - b.timestamp
    );
    if (filter === 'cards') list = list.filter((e) => e.kind === 'card');
    if (filter === 'score') list = list.filter((e) => e.kind === 'score');
    if (playerFilter !== 'all') {
      list = list.filter((e) => {
        if (e.kind === 'card') return e.playedBySlot === playerFilter;
        if (e.kind === 'score' || e.kind === 'turn') return e.slot === playerFilter;
        return e.turnOwnerSlot === playerFilter;
      });
    }
    return list;
  }, [room?.events, filter, playerFilter, newestFirst]);

  const turnGroups = useMemo(() => {
    const groups: Array<{
      turnNumber: number;
      ownerSlot: PlayerSlotKey | null;
      items: MatchEvent[];
    }> = [];
    for (const ev of events) {
      const t = ev.turnNumber || 0;
      const evOwner: PlayerSlotKey | null =
        ev.turnOwnerSlot === 'p1' || ev.turnOwnerSlot === 'p2'
          ? ev.turnOwnerSlot
          : ev.kind === 'turn' && (ev.slot === 'p1' || ev.slot === 'p2')
          ? ev.slot
          : ev.kind === 'card' && (ev.playedBySlot === 'p1' || ev.playedBySlot === 'p2')
          ? ev.playedBySlot
          : null;
      const last = groups[groups.length - 1];
      if (last && last.turnNumber === t) {
        last.items.push(ev);
        if (!last.ownerSlot && evOwner) last.ownerSlot = evOwner;
      } else {
        groups.push({ turnNumber: t, ownerSlot: evOwner, items: [ev] });
      }
    }
    return groups;
  }, [events]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-[#FF4655]" />
      </div>
    );
  }

  if (!room) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-[#8B9BB4]">No se encontró esta sala.</p>
        <button
          type="button"
          onClick={onBack}
          className="clip-chamfer-sm font-hud mt-4 bg-[#FF4655] px-5 py-2.5 text-xs font-bold uppercase text-[#ECE8E1]"
        >
          VOLVER AL INICIO
        </button>
      </div>
    );
  }

  const isHost = room.hostUid === profile.uid;
  const mySlot: PlayerSlotKey | null =
    room.players.p1.uid === profile.uid
      ? 'p1'
      : room.players.p2?.uid === profile.uid
      ? 'p2'
      : null;
  const isFinished = room.status === 'finished';
  const tcgCfg = TCG_CATALOG[room.tcg] || TCG_CATALOG.yugioh;

  const assistantAlive =
    Boolean(room.assistant) && now - (room.assistant?.lastHeartbeatAt || 0) < 35_000;

  const selectedEvent =
    selectedEventId && room.events ? room.events[selectedEventId] || null : null;

  const cardCount = Object.values(room.events || {}).filter((e) => e.kind === 'card').length;

  const handleManualCard = async (card: CardData) => {
    await logCardPlay({
      room,
      card,
      source: 'manual',
      confidence: 'high',
      explicitSlot: mySlot ?? room.turnState.activeSlot ?? 'unknown',
    });
  };

  const handleInviteFriend = async (friendUid: string) => {
    await inviteFriendToRoom(room, friendUid, profile);
    setInvitedSet((prev) => ({ ...prev, [friendUid]: true }));
  };

  const getPlayerName = (slot?: PlayerSlotKey | 'unknown' | null) => {
    if (slot === 'p1') return room.players.p1.displayName;
    if (slot === 'p2' && room.players.p2) return room.players.p2.displayName;
    return 'Sin asignar';
  };

  return (
    <PullToRefresh onRefresh={handleRefreshRoom}>
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-3 pb-28 pt-3 sm:px-4">
      {/* Sticky Tactical HUD Header */}
      <header className="hud-surface sticky top-2 z-30 flex items-center justify-between gap-2 border-l-2 border-l-[#FF4655] px-3 py-2.5 shadow-xl backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!isFinished && room.status === 'active' && mySlot) {
                setShowAbandon(true);
              } else {
                onBack();
              }
            }}
            className="border border-[#ECE8E1]/15 bg-[#0A1017] p-2 text-[#8B9BB4] hover:border-[#ECE8E1] hover:text-[#ECE8E1]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="font-display truncate text-xl font-black uppercase leading-none text-[#ECE8E1]">
                {room.name}
              </h1>
              <span className="shrink-0 bg-[#F5B731]/15 px-1.5 py-0.5 font-mono-tech text-[10px] font-bold text-[#F5B731]">
                #{room.roomCode}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono-tech text-[10px] uppercase text-[#8B9BB4]">
              <span>{tcgCfg.shortName}</span>
              <span>//</span>
              <span
                className={`inline-flex items-center gap-1 ${
                  assistantAlive ? 'text-[#10F5B8]' : 'text-[#8B9BB4]'
                }`}
              >
                <Radio className="h-3 w-3" />
                {room.assistant
                  ? assistantAlive
                    ? `SCANNER ${room.assistant.status === 'scanning' ? 'LOCKED' : 'READY'}`
                    : 'SCANNER PAUSED'
                  : 'SIN ASISTENTE'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={refreshingBtn}
            onClick={() => void handleRefreshRoom()}
            title="Actualizar sala desde BD"
            className="border border-[#ECE8E1]/15 bg-[#0A1017] p-2 text-[#8B9BB4] hover:border-[#10F5B8] hover:text-[#10F5B8]"
          >
            <RefreshCw className={`h-4 w-4 ${refreshingBtn ? 'animate-spin text-[#10F5B8]' : ''}`} />
          </button>
          {!isFinished && (
            <button
              type="button"
              onClick={() => {
                setQrTab(room.players.p2 ? 'assistant' : 'player');
                setShowQrModal(true);
              }}
              className="font-hud inline-flex items-center gap-1 border border-[#00D1FF]/45 bg-[#00D1FF]/10 px-2.5 py-2 text-xs font-bold uppercase text-[#00D1FF] hover:bg-[#00D1FF]/20"
              title="Códigos QR e invitaciones"
            >
              <QrCode className="h-4 w-4" />
              <span className="hidden sm:inline">QRS</span>
            </button>
          )}
          {!isFinished && isHost && (
            <button
              type="button"
              onClick={() => setShowFinish(true)}
              className="font-hud inline-flex items-center gap-1 border border-[#FF4655]/50 bg-[#FF4655]/15 px-2.5 py-2 text-xs font-bold uppercase text-[#FF4655] hover:bg-[#FF4655]/25"
              title="Finalizar sala"
            >
              <Flag className="h-4 w-4" />
              <span className="hidden sm:inline">FIN</span>
            </button>
          )}
          {!isFinished && !isHost && mySlot && room.status === 'active' && (
            <button
              type="button"
              onClick={() => setShowAbandon(true)}
              className="font-hud inline-flex items-center gap-1 border border-[#FF4655]/50 bg-[#FF4655]/15 px-2.5 py-2 text-xs font-bold uppercase text-[#FF4655] hover:bg-[#FF4655]/25"
              title="Abandonar partida"
            >
              <Flag className="h-4 w-4" />
              <span className="hidden sm:inline">SALIR</span>
            </button>
          )}
        </div>
      </header>

      {/* Finished Banner */}
      {isFinished && (
        <div className="hazard-bg mt-3 border border-[#F5B731]/50 bg-[#0F1923] p-4">
          <div className="flex items-center gap-3">
            <Trophy className="h-6 w-6 shrink-0 text-[#F5B731]" />
            <div>
              <div className="font-display text-2xl font-black uppercase leading-none text-[#ECE8E1]">
                MATCH FINALIZADO //{' '}
                {room.winner === 'p1'
                  ? `GANÓ ${room.players.p1.displayName}`
                  : room.winner === 'p2' && room.players.p2
                  ? `GANÓ ${room.players.p2.displayName}`
                  : room.winner === 'draw'
                  ? 'EMPATE'
                  : 'SIN DEFINIR'}
              </div>
              <div className="font-mono-tech mt-1 text-[11px] uppercase text-[#8B9BB4]">
                DURACIÓN {formatSeconds(room.durationSec || 0)} · {cardCount} CARTAS ·{' '}
                {room.endReason || 'FINALIZADA'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Missing Device Callout — Solo Testing Friendly */}
      {!isFinished && (!room.players.p2 || !room.assistant) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-[#00D1FF] bg-[#0F1923]/95 px-3.5 py-2.5 text-xs">
          <div className="text-[#8B9BB4]">
            {!room.assistant
              ? 'Podés vincular ya el 3er celular Asistente (incluso jugando de a 1 solo player para testear cartas).'
              : 'Modo 1 Player + Asistente listo para testear. El Jugador 2 puede sumarse cuando quiera.'}
          </div>
          <button
            type="button"
            onClick={() => {
              setQrTab(!room.assistant ? 'assistant' : 'player');
              setShowQrModal(true);
            }}
            className="clip-chamfer-sm font-hud bg-[#00D1FF] px-3 py-1.5 text-[11px] font-bold uppercase text-[#0A1017] hover:brightness-110"
          >
            {!room.assistant ? 'QR ASISTENTE' : 'QR JUGADOR 2'}
          </button>
        </div>
      )}

      {/* Always-Active Scoreboard */}
      <div className="mt-3">
        <ScoreControlBar
          room={room}
          mySlot={mySlot}
          disabled={isFinished}
          onAdjustScore={(slot, delta) =>
            adjustPlayerScore({ room, slot, delta, changedByUid: profile.uid })
          }
        />
      </div>

      {/* Chess-Clock Turn Control */}
      <div className="mt-3">
        <TurnClockBar
          room={room}
          mySlot={mySlot}
          onClaimTurn={(slot, allowSoloNext) => claimPlayerTurn(room, slot, allowSoloNext)}
          onChangePhase={(phase) => setTurnPhase(room.id, phase)}
        />
      </div>

      {/* Log Filter Bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="hud-surface flex items-center gap-1 p-1 text-xs">
          {[
            { id: 'all', label: `TODO (${Object.keys(room.events || {}).length})` },
            { id: 'cards', label: `CARTAS (${cardCount})` },
            { id: 'score', label: 'LP' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id as 'all' | 'cards' | 'score')}
              className={`font-hud px-2.5 py-1 text-[11px] font-bold uppercase transition ${
                filter === opt.id
                  ? 'bg-[#FF4655] text-[#ECE8E1]'
                  : 'text-[#8B9BB4] hover:text-[#ECE8E1]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setNewestFirst((v) => !v)}
          className="font-mono-tech border border-[#ECE8E1]/15 bg-[#0F1923] px-2.5 py-1.5 text-[10px] font-bold uppercase text-[#8B9BB4] hover:border-[#ECE8E1]/40 hover:text-[#ECE8E1]"
        >
          {newestFirst ? '↓ RECIENTES' : '↑ CRONOLÓGICO'}
        </button>
      </div>

      {/* Player Color Legend & Quick Filter */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setPlayerFilter('all')}
          className={`font-mono-tech inline-flex items-center gap-1.5 border px-2.5 py-1 text-[10px] font-bold uppercase transition ${
            playerFilter === 'all'
              ? 'border-[#ECE8E1]/50 bg-[#ECE8E1]/12 text-[#ECE8E1]'
              : 'border-[#ECE8E1]/12 bg-[#0F1923]/70 text-[#8B9BB4] hover:text-[#ECE8E1]'
          }`}
        >
          TODOS
        </button>
        <button
          type="button"
          onClick={() => setPlayerFilter((curr) => (curr === 'p1' ? 'all' : 'p1'))}
          className={`font-hud inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-bold uppercase transition ${
            playerFilter === 'p1'
              ? 'border-[#3B82F6] bg-[#1D4ED8] text-[#ECE8E1] shadow-md shadow-[#1D4ED8]/30'
              : 'border-[#3B82F6]/45 bg-[#1D4ED8]/20 text-[#93C5FD] hover:bg-[#1D4ED8]/30'
          }`}
        >
          <span
            className={`h-2 w-2 shrink-0 ${
              playerFilter === 'p1' ? 'bg-[#ECE8E1]' : 'bg-[#3B82F6]'
            }`}
          />
          P1 · {room.players.p1.displayName}
        </button>
        {room.players.p2 && (
          <button
            type="button"
            onClick={() => setPlayerFilter((curr) => (curr === 'p2' ? 'all' : 'p2'))}
            className={`font-hud inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-bold uppercase transition ${
              playerFilter === 'p2'
                ? 'border-[#00D1FF] bg-[#00D1FF] text-[#0A1017] shadow-md shadow-[#00D1FF]/25'
                : 'border-[#00D1FF]/45 bg-[#00D1FF]/15 text-[#66E3FF] hover:bg-[#00D1FF]/25'
            }`}
          >
            <span
              className={`h-2 w-2 shrink-0 ${
                playerFilter === 'p2' ? 'bg-[#0A1017]' : 'bg-[#00D1FF]'
              }`}
            />
            P2 · {room.players.p2.displayName}
          </button>
        )}
      </div>

      {/* Live Timeline Grouped by Turn */}
      <div className="mt-3 space-y-4">
        {turnGroups.length === 0 ? (
          <div className="border border-dashed border-[#ECE8E1]/15 bg-[#0F1923]/50 p-8 text-center">
            <Crosshair className="mx-auto h-7 w-7 text-[#FF4655]/70" />
            <p className="font-hud mt-2 text-sm font-bold uppercase text-[#ECE8E1]">
              ARENA LISTA PARA REGISTRAR
            </p>
            <p className="mt-1 text-xs text-[#8B9BB4]">
              Tocá &quot;¡ES MI TURNO!&quot; y pasá una carta frente al Asistente (o cargala manual abajo).
            </p>
          </div>
        ) : (
          turnGroups.map((group, idx) => {
            const turnOwnerName =
              group.ownerSlot === 'p1'
                ? room.players.p1.displayName
                : group.ownerSlot === 'p2' && room.players.p2
                ? room.players.p2.displayName
                : null;
            const turnBadgeStyle =
              group.ownerSlot === 'p1'
                ? 'border-[#3B82F6]/60 bg-[#1D4ED8]/24 text-[#93C5FD]'
                : group.ownerSlot === 'p2'
                ? 'border-[#00D1FF]/60 bg-[#00D1FF]/16 text-[#4CE0FF]'
                : 'border-[#F5B731]/35 bg-[#F5B731]/10 text-[#F5B731]';
            const turnLineStyle =
              group.ownerSlot === 'p1'
                ? 'bg-[#3B82F6]/35'
                : group.ownerSlot === 'p2'
                ? 'bg-[#00D1FF]/35'
                : 'bg-[#ECE8E1]/10';

            return (
            <section key={`${group.turnNumber}-${idx}`} className="space-y-2">
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono-tech border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${turnBadgeStyle}`}
                >
                  {group.turnNumber > 0
                    ? `TURNO ${String(group.turnNumber).padStart(2, '0')}${
                        turnOwnerName
                          ? ` // ${group.ownerSlot?.toUpperCase()} · ${turnOwnerName}`
                          : ''
                      }`
                    : 'PREPARACIÓN'}
                </span>
                <div className={`h-px flex-1 ${turnLineStyle}`} />
              </div>

              {group.items.map((ev) => {
                if (ev.kind === 'card' && ev.card) {
                  const judgeCount = Object.keys(ev.judgeMessages || {}).length;
                  const isP1 = ev.playedBySlot === 'p1';
                  const isP2 = ev.playedBySlot === 'p2';
                  const cardContainerClass = isP1
                    ? 'border border-[#3B82F6]/45 border-l-4 border-l-[#2563EB] bg-gradient-to-br from-[#1D4ED8]/26 via-[#111E3A]/96 to-[#0B1224]/98 hover:border-[#3B82F6]/80'
                    : isP2
                    ? 'border border-[#00D1FF]/45 border-l-4 border-l-[#00D1FF] bg-gradient-to-br from-[#00D1FF]/20 via-[#092B38]/95 to-[#081A24]/98 hover:border-[#00D1FF]/80'
                    : 'border border-[#F5B731]/40 border-l-4 border-l-[#F5B731] bg-gradient-to-br from-[#F5B731]/15 via-[#221B11]/95 to-[#14120F]/98 hover:border-[#F5B731]/75';
                  const imgFrameClass = isP1
                    ? 'border-[#3B82F6]/65'
                    : isP2
                    ? 'border-[#00D1FF]/65'
                    : 'border-[#F5B731]/50';
                  const playerPillClass = isP1
                    ? 'bg-[#1D4ED8] text-[#ECE8E1]'
                    : isP2
                    ? 'bg-[#00D1FF] text-[#0A1017]'
                    : 'bg-[#F5B731]/25 text-[#F5B731]';
                  const slotPrefix = isP1 ? 'P1 · ' : isP2 ? 'P2 · ' : '';

                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEventId(ev.id)}
                      className={`group flex w-full gap-3 p-3 text-left shadow-lg transition active:scale-[0.995] ${cardContainerClass}`}
                    >
                      {ev.card.imageSmallUrl ? (
                        <img
                          src={ev.card.imageSmallUrl}
                          alt={ev.card.nameEn}
                          className={`h-24 w-16 shrink-0 border-2 object-cover shadow ${imgFrameClass}`}
                        />
                      ) : (
                        <div className={`h-24 w-16 shrink-0 border-2 bg-[#16222E] ${imgFrameClass}`} />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[10px] font-bold uppercase">
                            <span className={`px-2 py-0.5 font-black tracking-wide ${playerPillClass}`}>
                              {slotPrefix}
                              {getPlayerName(ev.playedBySlot)}
                            </span>
                            <span className="bg-[#0A1017]/75 px-1.5 py-0.5 text-[#F5B731]">
                              {formatMatchMinute(ev.matchElapsedSec)}
                            </span>
                            {ev.source === 'scanner' && (
                              <span className="bg-[#10F5B8]/18 px-1.5 py-0.5 text-[#10F5B8]">
                                SCAN
                              </span>
                            )}
                            {ev.source === 'voice' && (
                              <span className="bg-[#00D1FF]/18 px-1.5 py-0.5 text-[#00D1FF]">
                                🎙 VOZ
                              </span>
                            )}
                            {ev.source === 'manual' && (
                              <span className="bg-[#ECE8E1]/14 px-1.5 py-0.5 text-[#ECE8E1]/80">
                                MANUAL
                              </span>
                            )}
                          </div>
                          <ExternalLink className="h-3.5 w-3.5 text-[#8B9BB4] transition group-hover:text-[#F5B731]" />
                        </div>

                        {/* Official verified API Card Name ONLY (never voice STT typo!) */}
                        <h4 className="font-display mt-1.5 truncate text-2xl font-black uppercase leading-none text-[#ECE8E1]">
                          {ev.card.nameEn || ev.card.nameEs}
                        </h4>

                        {/* High-signal Battle Stats (ATK / DEF / Type) — clean scannable HUD without summary clutter */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono-tech text-[11px] font-bold uppercase">
                          {ev.card.atk != null ? (
                            <>
                              <span className="border border-[#FF4655]/50 bg-[#FF4655]/18 px-2 py-0.5 text-[#FF8A93]">
                                ATK {ev.card.atk}
                              </span>
                              {ev.card.def != null && (
                                <span className="border border-[#00D1FF]/45 bg-[#00D1FF]/15 px-2 py-0.5 text-[#66E3FF]">
                                  DEF {ev.card.def}
                                </span>
                              )}
                              {ev.card.level != null && (
                                <span className="border border-[#F5B731]/35 bg-[#F5B731]/12 px-1.5 py-0.5 text-[10px] text-[#F5B731]">
                                  ★{ev.card.level}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="border border-[#F5B731]/40 bg-[#F5B731]/14 px-2 py-0.5 text-[10px] text-[#F5B731]">
                              {ev.card.type}
                              {ev.card.race ? ` · ${ev.card.race}` : ''}
                            </span>
                          )}
                          {ev.card.atk != null && (
                            <span className="truncate text-[10px] font-medium text-[#ECE8E1]/60">
                              {ev.card.type}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex items-center justify-between font-mono-tech text-[10px] uppercase">
                          <span className={isP1 ? 'text-[#93C5FD] group-hover:underline' : isP2 ? 'text-[#66E3FF] group-hover:underline' : 'text-[#F5B731] group-hover:underline'}>
                            VER DETALLE + EFECTO + JUEZ IA →
                          </span>
                          {judgeCount > 0 && (
                            <span className="inline-flex items-center gap-1 bg-[#F5B731]/20 px-1.5 py-0.5 font-bold text-[#F5B731]">
                              <Gavel className="h-3 w-3" />
                              {judgeCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                }

                if (ev.kind === 'score') {
                  const positive = (ev.delta || 0) >= 0;
                  const isP1 = ev.slot === 'p1';
                  const isP2 = ev.slot === 'p2';
                  const rowTone = isP1
                    ? 'border border-[#3B82F6]/35 border-l-4 border-l-[#2563EB] bg-[#101C36]/92'
                    : isP2
                    ? 'border border-[#00D1FF]/35 border-l-4 border-l-[#00D1FF] bg-[#0A2936]/92'
                    : 'border border-[#ECE8E1]/10 border-l-4 border-l-[#F5B731] bg-[#0F1923]/90';
                  return (
                    <div
                      key={ev.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 text-xs ${rowTone}`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {positive ? (
                          <TrendingUp className="h-4 w-4 shrink-0 text-[#10F5B8]" />
                        ) : (
                          <TrendingDown className="h-4 w-4 shrink-0 text-[#FF4655]" />
                        )}
                        <span
                          className={`font-mono-tech shrink-0 px-1.5 py-0.5 text-[10px] font-black uppercase ${
                            isP1
                              ? 'bg-[#1D4ED8] text-[#ECE8E1]'
                              : isP2
                              ? 'bg-[#00D1FF] text-[#0A1017]'
                              : 'bg-[#16222E] text-[#ECE8E1]'
                          }`}
                        >
                          {isP1 ? 'P1' : isP2 ? 'P2' : 'LP'}
                        </span>
                        <span className="font-hud truncate font-bold uppercase text-[#ECE8E1]">
                          {ev.playerName}
                        </span>
                        <span
                          className={`font-mono-tech font-bold ${
                            positive ? 'text-[#10F5B8]' : 'text-[#FF4655]'
                          }`}
                        >
                          {positive ? `+${ev.delta}` : ev.delta} {tcgCfg.scoreLabel}
                        </span>
                      </div>
                      <span className="font-mono-tech shrink-0 font-bold text-[#ECE8E1]">
                        {ev.previousScore} → {ev.newScore}
                      </span>
                    </div>
                  );
                }

                if (ev.kind === 'turn') {
                  const isP1 = ev.slot === 'p1';
                  const isP2 = ev.slot === 'p2';
                  const turnRowClass = isP1
                    ? 'border border-[#3B82F6]/45 bg-[#1D4ED8]/20 text-[#93C5FD]'
                    : isP2
                    ? 'border border-[#00D1FF]/45 bg-[#00D1FF]/16 text-[#66E3FF]'
                    : 'border border-[#ECE8E1]/10 bg-[#16222E]/60 text-[#8B9BB4]';
                  return (
                    <div
                      key={ev.id}
                      className={`flex items-center justify-between px-3 py-1.5 font-mono-tech text-[10px] font-bold uppercase ${turnRowClass}`}
                    >
                      <span>
                        ⏱ INICIÓ <strong className="text-[#ECE8E1]">TURNO {ev.turnNumber}</strong>{' '}
                        // {isP1 ? 'P1 · ' : isP2 ? 'P2 · ' : ''}
                        {ev.playerName}
                      </span>
                      <span>{formatMatchMinute(ev.matchElapsedSec)}</span>
                    </div>
                  );
                }

                return (
                  <div
                    key={ev.id}
                    className="bg-[#0F1923]/60 px-3 py-1.5 text-center font-mono-tech text-[10px] uppercase tracking-wider text-[#8B9BB4]"
                  >
                    {ev.text}
                  </div>
                );
              })}
            </section>
            );
          })
        )}
      </div>

      {/* Fixed Bottom Tactical Dock */}
      {!isFinished && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#ECE8E1]/12 bg-[#0A1017]/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-2xl items-center gap-2">
            <button
              type="button"
              onClick={() => setShowManualAdd(true)}
              className="clip-chamfer-sm font-hud flex flex-1 items-center justify-center gap-2 bg-[#FF4655] px-4 py-3 text-xs font-bold uppercase tracking-widest text-[#ECE8E1] shadow-lg shadow-[#FF4655]/25 transition active:scale-[0.98] hover:bg-[#ff5b68]"
            >
              <Plus className="h-4 w-4 stroke-[2.75]" />
              CARGAR CARTA MANUAL
            </button>
            <button
              type="button"
              onClick={() => {
                setQrTab('assistant');
                setShowQrModal(true);
              }}
              className="clip-chamfer-sm font-hud inline-flex items-center justify-center gap-1.5 border border-[#10F5B8]/45 bg-[#10F5B8]/10 px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#10F5B8] hover:bg-[#10F5B8]/20"
            >
              <Camera className="h-4 w-4" />
              ASISTENTE
            </button>
          </div>
        </div>
      )}

      {/* QR & Pairing Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0A1017]/90 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="clip-chamfer hud-surface max-h-[92vh] w-full max-w-md overflow-y-auto p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-black uppercase text-[#ECE8E1]">
                CONECTAR DISPOSITIVOS
              </h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="border border-[#ECE8E1]/15 p-1.5 text-[#8B9BB4] hover:border-[#FF4655] hover:text-[#ECE8E1]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1 border border-[#ECE8E1]/12 bg-[#0A1017] p-1">
              <button
                type="button"
                onClick={() => setQrTab('assistant')}
                className={`font-hud py-2 text-xs font-bold uppercase tracking-wider transition ${
                  qrTab === 'assistant'
                    ? 'bg-[#10F5B8] text-[#0A1017]'
                    : 'text-[#8B9BB4] hover:text-[#ECE8E1]'
                }`}
              >
                📱 ASISTENTE
              </button>
              <button
                type="button"
                onClick={() => setQrTab('player')}
                className={`font-hud py-2 text-xs font-bold uppercase tracking-wider transition ${
                  qrTab === 'player'
                    ? 'bg-[#FF4655] text-[#ECE8E1]'
                    : 'text-[#8B9BB4] hover:text-[#ECE8E1]'
                }`}
              >
                👥 JUGADOR 2
              </button>
            </div>

            {qrTab === 'assistant' ? (
              <div className="mt-4 space-y-3">
                <QrCodeCard
                  title="QR EXCLUSIVO // ASISTENTE"
                  subtitle="Escanealo con el 3er celular (con tu misma cuenta Google u otra) para vincularlo como cámara oficial."
                  value={buildPairAssistantUrl(room.id, room.pairingToken)}
                  accent="violet"
                  onRotate={isHost ? () => void rotateAssistantToken(room.id) : undefined}
                />

                {room.assistant && (
                  <div className="flex items-center justify-between gap-2 border border-[#10F5B8]/40 bg-[#10F5B8]/10 p-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-hud flex items-center gap-1.5 font-bold uppercase text-[#10F5B8]">
                        <CheckCircle2 className="h-4 w-4" />
                        ASISTENTE CONECTADO
                      </div>
                      <div className="truncate text-[#ECE8E1]">
                        {room.assistant.deviceName} · {room.assistant.displayName}
                      </div>
                    </div>
                    {isHost && (
                      <button
                        type="button"
                        onClick={() => void unlinkAssistant(room.id)}
                        className="font-hud inline-flex items-center gap-1 border border-[#FF4655]/50 px-2.5 py-1.5 text-[11px] font-bold uppercase text-[#FF4655] hover:bg-[#FF4655]/15"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        QUITAR
                      </button>
                    )}
                  </div>
                )}

                {isHost && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowQrModal(false);
                      void onSwitchToAssistant();
                    }}
                    className="font-hud flex w-full items-center justify-center gap-2 border border-[#10F5B8]/45 bg-[#10F5B8]/10 py-2.5 text-xs font-bold uppercase tracking-wider text-[#10F5B8] hover:bg-[#10F5B8]/20"
                  >
                    <Camera className="h-4 w-4" />
                    USAR ESTE CELULAR COMO ASISTENTE
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <QrCodeCard
                  title="QR DE SALA // JUGADOR 2"
                  subtitle="Tu rival escanea este QR o ingresa el código para ver el HUD en vivo."
                  value={buildJoinRoomUrl(room.roomCode)}
                  codeLabel="CÓDIGO"
                  codeValue={room.roomCode}
                  accent="amber"
                />

                {isHost && !room.players.p2 && friends.length > 0 && (
                  <div className="hud-panel p-3">
                    <div className="font-mono-tech mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#F5B731]">
                      <UserPlus className="h-3.5 w-3.5" />
                      INVITAR AMIGO EN 1 TOQUE
                    </div>
                    <div className="max-h-36 space-y-1.5 overflow-y-auto">
                      {friends.map((f) => (
                        <div
                          key={f.uid}
                          className="flex items-center justify-between gap-2 bg-[#0A1017] px-3 py-2 text-xs"
                        >
                          <span className="font-hud truncate font-bold uppercase text-[#ECE8E1]">
                            {f.displayName}
                          </span>
                          <button
                            type="button"
                            disabled={invitedSet[f.uid]}
                            onClick={() => void handleInviteFriend(f.uid)}
                            className="font-hud bg-[#F5B731] px-2.5 py-1 text-[11px] font-bold uppercase text-[#0A1017] disabled:bg-[#10F5B8]/20 disabled:text-[#10F5B8]"
                          >
                            {invitedSet[f.uid] ? 'ENVIADO ✓' : 'INVITAR'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {showManualAdd && (
        <ManualCardModal
          tcg={room.tcg}
          onSelect={handleManualCard}
          onClose={() => setShowManualAdd(false)}
        />
      )}

      {selectedEvent && (
        <CardDetailModal
          room={room}
          event={selectedEvent}
          user={profile}
          readOnly={isFinished}
          onTogglePlayer={(slot) => updateCardPlayedBy(room.id, selectedEvent.id, slot)}
          onReplaceCard={(newCard) => correctCardInEvent(room, selectedEvent.id, newCard)}
          onRetryAi={() => retryCardExplanation(room, selectedEvent.id)}
          onAnalyzeContext={() => analyzeCardInMatchContext(room, selectedEvent.id)}
          onDeleteEvent={() => deleteMatchEvent(room.id, selectedEvent.id)}
          onAskJudge={(q) =>
            askJudgeOnEvent({ room, event: selectedEvent, user: profile, question: q })
          }
          onClose={() => setSelectedEventId(null)}
        />
      )}

      {showFinish && (
        <FinishGameModal
          room={room}
          roleLabel="Host"
          onConfirm={(winner, endReason) =>
            finishGameRoom({
              room,
              endedByUid: profile.uid,
              endedByRole: 'host',
              winner,
              endReason,
            })
          }
          onClose={() => setShowFinish(false)}
        />
      )}

      {showAbandon && (
        <AbandonMatchModal
          roomName={room.name}
          isSolo={!room.players.p2}
          onMinimize={() => {
            setShowAbandon(false);
            onBack();
          }}
          onSurrender={async () => {
            await abandonAndSurrenderMatch(room, profile);
            setShowAbandon(false);
            onBack();
          }}
          onClose={() => setShowAbandon(false)}
        />
      )}
    </div>
    </PullToRefresh>
  );
}
