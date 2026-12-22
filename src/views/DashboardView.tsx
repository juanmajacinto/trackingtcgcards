import { useState } from 'react';
import { signOut } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  Camera,
  Check,
  Clock,
  Copy,
  Crosshair,
  History,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Swords,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { CreateRoomModal } from '../components/CreateRoomModal';
import { PullToRefresh } from '../components/PullToRefresh';
import { QrScannerModal } from '../components/QrScannerModal';
import { StatsPanel } from '../components/StatsPanel';
import { auth } from '../lib/firebase';
import { formatDateShort, formatSeconds } from '../lib/format';
import type { ParsedQrAction } from '../lib/qr';
import {
  acceptFriendRequest,
  dismissRoomInvite,
  findUserByEmailOrCode,
  rejectFriendRequest,
  removeFriend,
  sendFriendRequest,
} from '../services/db/users';
import { TCG_CATALOG } from '../services/tcg/registry';
import type {
  FriendRecord,
  FriendRequest,
  RoomInvite,
  TcgId,
  UserGameSummary,
  UserProfile,
  UserStats,
} from '../types/tcg';

interface DashboardViewProps {
  profile: UserProfile;
  friends: FriendRecord[];
  friendRequests: FriendRequest[];
  roomInvites: RoomInvite[];
  games: UserGameSummary[];
  gamesLoaded: boolean;
  stats: UserStats | null;
  onRefresh: () => Promise<void>;
  onCreateRoom: (config: {
    name: string;
    tcg: TcgId;
    initialScore: number;
    invitedFriendUids: string[];
  }) => Promise<void>;
  onJoinByCode: (code: string) => Promise<void>;
  onAcceptInvite: (invite: RoomInvite) => Promise<void>;
  onOpenGame: (gameId: string, mode?: 'player' | 'assistant') => void;
  onQrAction: (action: NonNullable<ParsedQrAction>) => Promise<void>;
}

export function DashboardView({
  profile,
  friends,
  friendRequests,
  roomInvites,
  games,
  gamesLoaded,
  stats,
  onRefresh,
  onCreateRoom,
  onJoinByCode,
  onAcceptInvite,
  onOpenGame,
  onQrAction,
}: DashboardViewProps) {
  const [tab, setTab] = useState<'play' | 'friends' | 'stats' | 'history'>('play');
  const [refreshingBtn, setRefreshingBtn] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [friendSearch, setFriendSearch] = useState('');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendFeedback, setFriendFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const activeGames = games.filter((g) => g.status !== 'finished');
  const finishedGames = games.filter((g) => g.status === 'finished');

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim() || joinBusy) return;
    setJoinBusy(true);
    setJoinError(null);
    try {
      await onJoinByCode(joinCode.trim());
      setJoinCode('');
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'No se encontró la sala.');
    } finally {
      setJoinBusy(false);
    }
  };

  const handleCopyFriendCode = async () => {
    try {
      await navigator.clipboard.writeText(profile.friendCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleAddFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!friendSearch.trim() || friendBusy) return;
    setFriendBusy(true);
    setFriendFeedback(null);
    try {
      const target = await findUserByEmailOrCode(friendSearch);
      if (!target) {
        setFriendFeedback({
          type: 'err',
          text: 'No encontramos un usuario registrado con ese mail o código (primero debe ingresar al menos una vez).',
        });
      } else {
        await sendFriendRequest(profile, target);
        setFriendFeedback({
          type: 'ok',
          text: `Solicitud enviada a ${target.displayName} (${target.email}).`,
        });
        setFriendSearch('');
      }
    } catch (err) {
      setFriendFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al enviar solicitud.',
      });
    } finally {
      setFriendBusy(false);
    }
  };

  const handleManualRefresh = async () => {
    if (refreshingBtn) return;
    setRefreshingBtn(true);
    try {
      await onRefresh();
    } finally {
      setRefreshingBtn(false);
    }
  };

  return (
    <PullToRefresh onRefresh={onRefresh}>
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 pb-24 pt-4">
      {/* Top Tactical Header */}
      <header className="hud-surface relative flex items-center justify-between gap-3 border-l-2 border-l-[#FF4655] px-4 py-3 shadow-xl">
        <div className="flex min-w-0 items-center gap-3">
          {profile.photoURL ? (
            <img
              src={profile.photoURL}
              alt={profile.displayName}
              className="clip-chamfer-sm h-10 w-10 border border-[#FF4655]/60 object-cover"
            />
          ) : (
            <div className="clip-chamfer-sm font-display flex h-10 w-10 items-center justify-center bg-[#FF4655] text-xl font-black text-[#ECE8E1]">
              {profile.displayName[0]?.toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-hud truncate text-sm font-bold uppercase tracking-wider text-[#ECE8E1]">
                {profile.displayName}
              </span>
              <span className="hidden bg-[#FF4655]/15 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold uppercase text-[#FF4655] sm:inline">
                DUELIST
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyFriendCode()}
              className="mt-0.5 inline-flex items-center gap-1.5 font-mono-tech text-[11px] text-[#8B9BB4] transition hover:text-[#10F5B8]"
            >
              <span>ID //</span>
              <span className="font-bold text-[#F5B731]">{profile.friendCode}</span>
              {copiedCode ? (
                <Check className="h-3 w-3 text-[#10F5B8]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={refreshingBtn}
            onClick={() => void handleManualRefresh()}
            title="Actualizar desde Firebase"
            className="border border-[#ECE8E1]/15 bg-[#16222E] p-2 text-[#8B9BB4] transition hover:border-[#10F5B8] hover:text-[#10F5B8] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshingBtn ? 'animate-spin text-[#10F5B8]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            title="Cerrar sesión"
            className="border border-[#ECE8E1]/15 bg-[#16222E] p-2 text-[#8B9BB4] transition hover:border-[#FF4655] hover:text-[#FF4655]"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Pending Room Invites */}
      {roomInvites.length > 0 && (
        <div className="mt-3 space-y-2">
          {roomInvites.map((inv) => (
            <div
              key={inv.gameId}
              className="hazard-bg flex flex-wrap items-center justify-between gap-2 border border-[#F5B731]/50 bg-[#0F1923] p-3.5"
            >
              <div className="min-w-0">
                <div className="font-mono-tech flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#F5B731]">
                  <Bell className="h-3.5 w-3.5" />
                  INVITACIÓN ENTRANTE // {inv.fromName}
                </div>
                <div className="font-display mt-0.5 truncate text-xl font-extrabold uppercase text-[#ECE8E1]">
                  {inv.roomName}{' '}
                  <span className="font-mono-tech text-xs font-normal text-[#8B9BB4]">
                    #{inv.roomCode} · {TCG_CATALOG[inv.tcg]?.shortName || inv.tcg}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void dismissRoomInvite(profile.uid, inv.gameId)}
                  className="border border-[#ECE8E1]/15 bg-[#0A1017] p-2 text-[#8B9BB4] hover:text-[#ECE8E1]"
                >
                  <X className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void onAcceptInvite(inv)}
                  className="clip-chamfer-sm font-hud bg-[#10F5B8] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0A1017] hover:brightness-110"
                >
                  ENTRAR
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tactical Navigation Bar */}
      <nav className="hud-surface mt-4 grid grid-cols-4 gap-1 p-1">
        <button
          type="button"
          onClick={() => setTab('play')}
          className={`font-hud flex items-center justify-center gap-1 py-2.5 text-[11px] font-bold uppercase tracking-wider transition ${
            tab === 'play'
              ? 'clip-chamfer-sm bg-[#FF4655] text-[#ECE8E1]'
              : 'text-[#8B9BB4] hover:text-[#ECE8E1]'
          }`}
        >
          <Swords className="h-3.5 w-3.5" />
          ARENA
        </button>
        <button
          type="button"
          onClick={() => setTab('friends')}
          className={`font-hud relative flex items-center justify-center gap-1 py-2.5 text-[11px] font-bold uppercase tracking-wider transition ${
            tab === 'friends'
              ? 'clip-chamfer-sm bg-[#FF4655] text-[#ECE8E1]'
              : 'text-[#8B9BB4] hover:text-[#ECE8E1]'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          AMIGOS
          {friendRequests.length > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center bg-[#10F5B8] px-1 font-mono-tech text-[10px] font-black text-[#0A1017]">
              {friendRequests.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('stats')}
          className={`font-hud flex items-center justify-center gap-1 py-2.5 text-[11px] font-bold uppercase tracking-wider transition ${
            tab === 'stats'
              ? 'clip-chamfer-sm bg-[#F5B731] text-[#0A1017]'
              : 'text-[#8B9BB4] hover:text-[#ECE8E1]'
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" />
          STATS
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`font-hud flex items-center justify-center gap-1 py-2.5 text-[11px] font-bold uppercase tracking-wider transition ${
            tab === 'history'
              ? 'clip-chamfer-sm bg-[#FF4655] text-[#ECE8E1]'
              : 'text-[#8B9BB4] hover:text-[#ECE8E1]'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          LOGS ({finishedGames.length})
        </button>
      </nav>

      {/* TAB: ARENA / SALAS */}
      {tab === 'play' && (
        <div className="mt-4 space-y-4">
          {/* Primary Action Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="clip-chamfer group relative flex items-center gap-3.5 border border-[#FF4655]/55 bg-gradient-to-br from-[#FF4655]/20 via-[#0F1923] to-[#0F1923] p-4 text-left shadow-lg transition hover:border-[#FF4655] active:scale-[0.99]"
            >
              <div className="clip-chamfer-sm flex h-12 w-12 shrink-0 items-center justify-center bg-[#FF4655] text-[#ECE8E1] shadow-lg shadow-[#FF4655]/25">
                <Plus className="h-6 w-6 stroke-[2.5]" />
              </div>
              <div>
                <div className="font-mono-tech text-[9px] uppercase tracking-[0.2em] text-[#FF4655]">
                  01 // NEW MATCH
                </div>
                <div className="font-display text-2xl font-black uppercase leading-tight text-[#ECE8E1]">
                  CREAR SALA
                </div>
                <div className="text-[11px] text-[#8B9BB4]">
                  TCG, LP iniciales e invitación
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="clip-chamfer group relative flex items-center gap-3.5 border border-[#00D1FF]/45 bg-gradient-to-br from-[#00D1FF]/15 via-[#0F1923] to-[#0F1923] p-4 text-left shadow-lg transition hover:border-[#00D1FF] active:scale-[0.99]"
            >
              <div className="clip-chamfer-sm flex h-12 w-12 shrink-0 items-center justify-center border border-[#00D1FF]/60 bg-[#00D1FF]/15 text-[#00D1FF]">
                <QrCode className="h-6 w-6" />
              </div>
              <div>
                <div className="font-mono-tech text-[9px] uppercase tracking-[0.2em] text-[#00D1FF]">
                  02 // QR LINK
                </div>
                <div className="font-display text-2xl font-black uppercase leading-tight text-[#ECE8E1]">
                  ESCANEAR QR
                </div>
                <div className="text-[11px] text-[#8B9BB4]">
                  Unirse o vincular Asistente
                </div>
              </div>
            </button>
          </div>

          {/* Join by Code */}
          <form onSubmit={handleJoinSubmit} className="hud-surface p-4">
            <label className="font-mono-tech block text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
              UNIRSE CON CÓDIGO DE SALA
            </label>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                maxLength={8}
                placeholder="EJ: A7K9P2"
                className="font-mono-tech flex-1 border border-[#ECE8E1]/15 bg-[#0A1017] px-3.5 py-2.5 text-sm font-bold uppercase tracking-[0.25em] text-[#ECE8E1] outline-none placeholder:tracking-normal placeholder:text-[#8B9BB4]/50 focus:border-[#00D1FF]"
              />
              <button
                type="submit"
                disabled={joinBusy || joinCode.trim().length < 4}
                className="clip-chamfer-sm font-hud bg-[#ECE8E1] px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-[#0A1017] transition hover:bg-white disabled:opacity-35"
              >
                {joinBusy ? '...' : 'ENTRAR'}
              </button>
            </div>
            {joinError && <p className="mt-2 text-xs text-[#FF4655]">{joinError}</p>}
          </form>

          {/* Active Rooms */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-mono-tech text-[10px] font-bold uppercase tracking-[0.22em] text-[#8B9BB4]">
                SALAS ACTIVAS // {activeGames.length}
              </h2>
              <div className="ml-3 h-px flex-1 bg-[#ECE8E1]/10" />
            </div>

            {!gamesLoaded ? (
              <div className="hud-surface p-6 text-center font-mono-tech text-xs uppercase text-[#8B9BB4]">
                CARGANDO TUS SALAS DESDE FIREBASE...
              </div>
            ) : activeGames.length === 0 ? (
              <div className="border border-dashed border-[#ECE8E1]/15 bg-[#0F1923]/50 p-6 text-center text-xs text-[#8B9BB4]">
                Sin salas abiertas. Tocá <strong className="text-[#ECE8E1]">CREAR SALA</strong> para iniciar un duelo.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeGames.map((g) => (
                  <div
                    key={g.gameId}
                    className="hud-surface border-l-2 border-l-[#10F5B8] p-4 shadow-md"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 bg-[#10F5B8]/15 px-2 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#10F5B8]">
                          <span className="h-1.5 w-1.5 animate-pulse bg-[#10F5B8]" />
                          {g.status === 'lobby' ? 'LOBBY' : 'LIVE'}
                        </span>
                        <span className="bg-[#F5B731]/15 px-2 py-0.5 font-mono-tech text-[10px] font-bold text-[#F5B731]">
                          {TCG_CATALOG[g.tcg]?.shortName || g.tcg}
                        </span>
                        <span className="font-mono-tech text-[11px] text-[#8B9BB4]">
                          #{g.roomCode}
                        </span>
                      </div>
                      <span className="font-mono-tech text-[11px] text-[#8B9BB4]">
                        {g.cardCount} CARTAS
                      </span>
                    </div>

                    <h3 className="font-display mt-1.5 truncate text-2xl font-extrabold uppercase text-[#ECE8E1]">
                      {g.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#8B9BB4]">
                      <span className="text-[#FF4655] font-semibold">{g.p1Name}</span>{' '}
                      <span className="font-mono-tech text-[#ECE8E1]">({g.p1Score})</span> vs{' '}
                      <span className="text-[#00D1FF] font-semibold">{g.p2Name}</span>{' '}
                      <span className="font-mono-tech text-[#ECE8E1]">({g.p2Score})</span>
                    </p>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenGame(g.gameId, 'player')}
                        className="clip-chamfer-sm font-hud flex-1 bg-[#FF4655] px-3 py-2 text-xs font-bold uppercase tracking-wider text-[#ECE8E1] transition hover:bg-[#ff5b68]"
                      >
                        ENTRAR AL HUD
                      </button>
                      {(g.role === 'host' || g.role === 'assistant') && (
                        <button
                          type="button"
                          onClick={() => onOpenGame(g.gameId, 'assistant')}
                          className="clip-chamfer-sm font-hud inline-flex items-center justify-center gap-1.5 border border-[#10F5B8]/50 bg-[#10F5B8]/10 px-3 py-2 text-xs font-bold uppercase tracking-wider text-[#10F5B8] hover:bg-[#10F5B8]/20"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          ASISTENTE
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: FRIENDS */}
      {tab === 'friends' && (
        <div className="mt-4 space-y-4">
          <form onSubmit={handleAddFriend} className="hud-surface p-4">
            <label className="font-mono-tech flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-[#F5B731]">
              <UserPlus className="h-3.5 w-3.5" />
              AGREGAR AMIGO REGISTRADO
            </label>
            <p className="mt-1 text-xs text-[#8B9BB4]">
              Buscá por email de Google o por su código{' '}
              <span className="font-mono-tech text-[#ECE8E1]">TCG-XXXX</span>.
            </p>
            <div className="mt-2.5 flex gap-2">
              <input
                type="text"
                value={friendSearch}
                onChange={(e) => setFriendSearch(e.target.value)}
                placeholder="email@gmail.com o TCG-XXXX"
                className="flex-1 border border-[#ECE8E1]/15 bg-[#0A1017] px-3.5 py-2.5 text-sm text-[#ECE8E1] outline-none focus:border-[#F5B731]"
              />
              <button
                type="submit"
                disabled={friendBusy || !friendSearch.trim()}
                className="clip-chamfer-sm font-hud bg-[#F5B731] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-[#0A1017] hover:brightness-110 disabled:opacity-35"
              >
                {friendBusy ? '...' : 'ENVIAR'}
              </button>
            </div>
            {friendFeedback && (
              <p
                className={`mt-2 text-xs ${
                  friendFeedback.type === 'ok' ? 'text-[#10F5B8]' : 'text-[#FF4655]'
                }`}
              >
                {friendFeedback.text}
              </p>
            )}
          </form>

          {friendRequests.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-mono-tech text-[10px] font-bold uppercase tracking-[0.2em] text-[#F5B731]">
                SOLICITUDES PENDIENTES // {friendRequests.length}
              </h3>
              {friendRequests.map((req) => (
                <div
                  key={req.fromUid}
                  className="flex items-center justify-between gap-2 border border-[#F5B731]/40 bg-[#F5B731]/10 p-3"
                >
                  <div className="min-w-0">
                    <div className="font-hud truncate text-sm font-bold uppercase text-[#ECE8E1]">
                      {req.fromName}
                    </div>
                    <div className="truncate text-xs text-[#8B9BB4]">{req.fromEmail}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void rejectFriendRequest(profile.uid, req.fromUid)}
                      className="border border-[#ECE8E1]/15 bg-[#0F1923] px-3 py-1.5 font-hud text-xs uppercase text-[#8B9BB4]"
                    >
                      NO
                    </button>
                    <button
                      type="button"
                      onClick={() => void acceptFriendRequest(profile, req)}
                      className="clip-chamfer-sm bg-[#10F5B8] px-3 py-1.5 font-hud text-xs font-bold uppercase text-[#0A1017]"
                    >
                      ACEPTAR
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div>
            <h3 className="font-mono-tech mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
              ESCUADRÓN DE AMIGOS // {friends.length}
            </h3>
            {friends.length === 0 ? (
              <div className="border border-dashed border-[#ECE8E1]/15 p-6 text-center text-xs text-[#8B9BB4]">
                Compartí tu código{' '}
                <strong className="font-mono-tech text-[#F5B731]">{profile.friendCode}</strong> para agregarse.
              </div>
            ) : (
              <div className="space-y-2">
                {friends.map((f) => (
                  <div
                    key={f.uid}
                    className="hud-surface flex items-center justify-between gap-3 p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {f.photoURL ? (
                        <img
                          src={f.photoURL}
                          alt={f.displayName}
                          className="clip-chamfer-sm h-9 w-9 object-cover"
                        />
                      ) : (
                        <div className="clip-chamfer-sm font-display flex h-9 w-9 items-center justify-center bg-[#16222E] text-base font-bold text-[#ECE8E1]">
                          {f.displayName[0]?.toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-hud truncate text-sm font-bold uppercase text-[#ECE8E1]">
                          {f.displayName}
                        </div>
                        <div className="truncate text-xs text-[#8B9BB4]">{f.email}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeFriend(profile.uid, f.uid)}
                      className="border border-[#ECE8E1]/15 px-2.5 py-1.5 font-hud text-[11px] uppercase text-[#8B9BB4] hover:border-[#FF4655] hover:text-[#FF4655]"
                    >
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: STATS (GEEK / PRO ANALYTICS) */}
      {tab === 'stats' && (
        <div className="mt-4">
          <StatsPanel
            stats={stats}
            finishedGames={finishedGames}
            myUid={profile.uid}
          />
        </div>
      )}

      {/* TAB: HISTORY (Per-player Mint Green Win / Crimson Red Loss styling!) */}
      {tab === 'history' && (
        <div className="mt-4 space-y-2.5">
          {finishedGames.length === 0 ? (
            <div className="border border-dashed border-[#ECE8E1]/15 p-8 text-center text-xs text-[#8B9BB4]">
              <Crosshair className="mx-auto mb-2 h-6 w-6 text-[#8B9BB4]/50" />
              Al finalizar una sala, todo el historial de turnos, LP, cartas y consultas al Juez quedará archivado acá.
            </div>
          ) : (
            finishedGames.map((g) => {
              const outcome =
                g.myResult ??
                (g.winner === 'draw'
                  ? 'draw'
                  : (g.winner === 'p1' && g.p1Uid === profile.uid) ||
                    (g.winner === 'p2' && g.p2Uid === profile.uid)
                  ? 'win'
                  : (g.winner === 'p1' && g.p2Uid === profile.uid) ||
                    (g.winner === 'p2' && g.p1Uid === profile.uid)
                  ? 'loss'
                  : 'neutral');

              const cardStyle =
                outcome === 'win'
                  ? 'border border-[#10F5B8]/45 border-l-[4px] border-l-[#10F5B8] bg-gradient-to-r from-[#10F5B8]/12 via-[#0F1923] to-[#0F1923] hover:border-[#10F5B8]'
                  : outcome === 'loss'
                  ? 'border border-[#FF4655]/45 border-l-[4px] border-l-[#FF4655] bg-gradient-to-r from-[#FF4655]/12 via-[#0F1923] to-[#0F1923] hover:border-[#FF4655]'
                  : outcome === 'draw'
                  ? 'border border-[#F5B731]/40 border-l-[4px] border-l-[#F5B731] bg-[#0F1923]/95 hover:border-[#F5B731]'
                  : 'hud-surface border-l-[4px] border-l-[#8B9BB4] hover:border-[#ECE8E1]/40';

              const outcomeLabel =
                outcome === 'win'
                  ? 'VICTORIA'
                  : outcome === 'loss'
                  ? 'DERROTA'
                  : outcome === 'draw'
                  ? 'EMPATE'
                  : 'FINALIZADA';

              const badgeStyle =
                outcome === 'win'
                  ? 'bg-[#10F5B8] text-[#0A1017]'
                  : outcome === 'loss'
                  ? 'bg-[#FF4655] text-[#ECE8E1]'
                  : outcome === 'draw'
                  ? 'bg-[#F5B731] text-[#0A1017]'
                  : 'bg-[#16222E] text-[#8B9BB4]';

              return (
                <button
                  key={g.gameId}
                  type="button"
                  onClick={() => onOpenGame(g.gameId, 'player')}
                  className={`block w-full p-4 text-left transition ${cardStyle}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 font-mono-tech text-[10px] font-black uppercase tracking-wider ${badgeStyle}`}
                      >
                        {outcomeLabel}
                      </span>
                      <span className="bg-[#16222E] px-2 py-0.5 font-mono-tech text-[10px] font-bold text-[#F5B731]">
                        {TCG_CATALOG[g.tcg]?.shortName || g.tcg}
                      </span>
                      <span className="font-mono-tech text-[11px] text-[#8B9BB4]">
                        {formatDateShort(g.endedAt || g.createdAt)}
                      </span>
                    </div>
                    <span className="font-mono-tech inline-flex items-center gap-1 text-xs text-[#8B9BB4]">
                      <Clock className="h-3 w-3" />
                      {formatSeconds(g.durationSec || 0)}
                    </span>
                  </div>

                  <h3 className="font-display mt-1.5 text-xl font-extrabold uppercase text-[#ECE8E1]">
                    {g.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B9BB4]">
                    <span>
                      <span className="text-[#FF4655]">{g.p1Name}</span>{' '}
                      <strong className="font-mono-tech text-[#ECE8E1]">{g.p1Score}</strong> vs{' '}
                      <span className="text-[#00D1FF]">{g.p2Name}</span>{' '}
                      <strong className="font-mono-tech text-[#ECE8E1]">{g.p2Score}</strong>
                    </span>
                    <span
                      className={`font-hud inline-flex items-center gap-1 font-bold uppercase ${
                        outcome === 'win'
                          ? 'text-[#10F5B8]'
                          : outcome === 'loss'
                          ? 'text-[#FF4655]'
                          : 'text-[#F5B731]'
                      }`}
                    >
                      <Trophy className="h-3.5 w-3.5" />
                      {g.cardCount} CARTAS
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      {showCreate && (
        <CreateRoomModal
          friends={friends}
          onCreate={async (cfg) => {
            await onCreateRoom(cfg);
            setShowCreate(false);
          }}
          onClose={() => setShowCreate(false)}
        />
      )}

      {showScanner && (
        <QrScannerModal
          onDetected={(action) => {
            setShowScanner(false);
            void onQrAction(action);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}
    </div>
    </PullToRefresh>
  );
}
