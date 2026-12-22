import { useCallback, useEffect, useRef, useState } from 'react';
import { getRedirectResult, onAuthStateChanged } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth } from './lib/firebase';
import type { ParsedQrAction } from './lib/qr';
import {
  createGameRoom,
  fetchUserGamesOnce,
  fetchUserStatsOnce,
  findRoomByCode,
  joinRoomAsPlayer,
  pairDeviceAsAssistant,
  subscribeUserGames,
  subscribeUserStats,
  syncMyPendingStats,
} from './services/db/games';
import {
  fetchSocialBundleOnce,
  subscribeFriendRequests,
  subscribeFriends,
  subscribeRoomInvites,
  syncUserProfile,
} from './services/db/users';
import type {
  FriendRecord,
  FriendRequest,
  RoomInvite,
  TcgId,
  UserGameSummary,
  UserProfile,
  UserStats,
} from './types/tcg';
import { AssistantView } from './views/AssistantView';
import { DashboardView } from './views/DashboardView';
import { LoginView } from './views/LoginView';
import { MatchView } from './views/MatchView';

const PENDING_ACTION_KEY = 'ttcg_pending_action_v1';
const LAST_ROUTE_KEY = 'ttcg_last_route_v1';

type ActiveRoute =
  | { view: 'dashboard' }
  | { view: 'match'; gameId: string }
  | { view: 'assistant'; gameId: string };

function extractUrlAction(): ParsedQrAction {
  const params = new URLSearchParams(window.location.search);
  const pairGame = params.get('pair');
  const pairToken = params.get('token');
  if (pairGame && pairToken) {
    return { type: 'pair', gameId: pairGame, token: pairToken };
  }
  const joinCode = params.get('join');
  if (joinCode) {
    return { type: 'join', roomCode: joinCode.trim().toUpperCase() };
  }
  return null;
}

function clearUrlQuery(): void {
  const cleanUrl = `${window.location.origin}${window.location.pathname}`;
  window.history.replaceState({}, '', cleanUrl);
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [friends, setFriends] = useState<FriendRecord[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [roomInvites, setRoomInvites] = useState<RoomInvite[]>([]);
  const [games, setGames] = useState<UserGameSummary[]>([]);
  const [gamesLoaded, setGamesLoaded] = useState(false);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [route, setRoute] = useState<ActiveRoute>({ view: 'dashboard' });
  const restoredRouteRef = useRef(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<ParsedQrAction>(() => {
    const fromUrl = extractUrlAction();
    if (fromUrl) {
      sessionStorage.setItem(PENDING_ACTION_KEY, JSON.stringify(fromUrl));
      clearUrlQuery();
      return fromUrl;
    }
    try {
      const saved = sessionStorage.getItem(PENDING_ACTION_KEY);
      return saved ? (JSON.parse(saved) as ParsedQrAction) : null;
    } catch {
      return null;
    }
  });

  const processingPendingRef = useRef(false);
  const syncedStatsIdsRef = useRef<Set<string>>(new Set());

  // Privately sync any finished matches not yet recorded in this user's own userStats/$uid
  useEffect(() => {
    if (!profile || !gamesLoaded) return;
    const missing = games.filter(
      (g) =>
        g.status === 'finished' &&
        (g.role === 'host' || g.role === 'player') &&
        !stats?.countedGames?.[g.gameId] &&
        !syncedStatsIdsRef.current.has(g.gameId)
    );
    if (missing.length === 0) return;
    missing.forEach((g) => syncedStatsIdsRef.current.add(g.gameId));
    void syncMyPendingStats(profile.uid, missing, stats);
  }, [profile, gamesLoaded, games, stats]);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  // Auth listener (properly awaits redirect result for iOS Safari before unlocking UI)
  useEffect(() => {
    let active = true;
    let redirectChecked = false;
    let latestUser: typeof auth.currentUser = auth.currentUser;

    const finalizeIfReady = async () => {
      if (!active || !redirectChecked) return;
      if (!latestUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const synced = await syncUserProfile(latestUser);
        if (active) setProfile(synced);
      } catch (err) {
        showToast(
          'err',
          err instanceof Error ? err.message : 'Error sincronizando tu perfil.'
        );
      } finally {
        if (active) setAuthReady(true);
      }
    };

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      latestUser = firebaseUser;
      void finalizeIfReady();
    });

    void getRedirectResult(auth)
      .then((cred) => {
        if (cred?.user) {
          latestUser = cred.user;
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Error completando acceso con Google.';
        showToast('err', msg);
      })
      .finally(() => {
        redirectChecked = true;
        void finalizeIfReady();
      });

    return () => {
      active = false;
      unsub();
    };
  }, [showToast]);

  const navigate = useCallback((next: ActiveRoute) => {
    setRoute(next);
    try {
      if (next.view === 'dashboard') {
        localStorage.removeItem(LAST_ROUTE_KEY);
      } else {
        localStorage.setItem(LAST_ROUTE_KEY, JSON.stringify(next));
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  // Realtime subscriptions for logged-in user (re-binds on manual pull-to-refresh)
  useEffect(() => {
    if (!profile) {
      setFriends([]);
      setFriendRequests([]);
      setRoomInvites([]);
      setGames([]);
      setGamesLoaded(false);
      setStats(null);
      return;
    }
    const u1 = subscribeFriends(profile.uid, setFriends);
    const u2 = subscribeFriendRequests(profile.uid, setFriendRequests);
    const u3 = subscribeRoomInvites(profile.uid, setRoomInvites);
    const u4 = subscribeUserGames(profile.uid, (list) => {
      setGames(list);
      setGamesLoaded(true);
    });
    const u5 = subscribeUserStats(profile.uid, setStats);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [profile, refreshTick]);

  const handleRefreshDashboard = useCallback(async () => {
    if (!profile) return;
    try {
      const [social, freshGames, freshStats] = await Promise.all([
        fetchSocialBundleOnce(profile.uid),
        fetchUserGamesOnce(profile.uid),
        fetchUserStatsOnce(profile.uid),
      ]);
      setFriends(social.friends);
      setFriendRequests(social.friendRequests);
      setRoomInvites(social.roomInvites);
      setGames(freshGames);
      setGamesLoaded(true);
      setStats(freshStats);
      setRefreshTick((n) => n + 1);
      showToast('ok', 'Datos sincronizados desde Firebase.');
    } catch {
      showToast('err', 'No se pudo actualizar. Verificá tu conexión.');
    }
  }, [profile, showToast]);

  // Auto-resume active match after accidental browser reload/close
  useEffect(() => {
    if (!profile || pendingAction || restoredRouteRef.current || games.length === 0) return;
    restoredRouteRef.current = true;
    try {
      const savedRaw = localStorage.getItem(LAST_ROUTE_KEY);
      if (!savedRaw) return;
      const saved = JSON.parse(savedRaw) as ActiveRoute;
      if (saved.view !== 'dashboard') {
        const match = games.find((g) => g.gameId === saved.gameId);
        if (match && match.status !== 'finished') {
          setRoute(saved);
          showToast('ok', `Sesión restaurada automáticamente en "${match.name}".`);
        } else {
          localStorage.removeItem(LAST_ROUTE_KEY);
        }
      }
    } catch {
      // Ignore parse error
    }
  }, [profile, pendingAction, games, showToast]);

  const executeQrAction = useCallback(
    async (action: NonNullable<ParsedQrAction>, user: UserProfile) => {
      try {
        if (action.type === 'pair') {
          const room = await pairDeviceAsAssistant({
            gameId: action.gameId,
            token: action.token,
            user,
            platform: 'web',
          });
          navigate({ view: 'assistant', gameId: room.id });
          showToast('ok', `Celular vinculado como Asistente en "${room.name}".`);
        } else {
          const info = await findRoomByCode(action.roomCode);
          if (!info) {
            throw new Error(`No existe ninguna sala con código ${action.roomCode}.`);
          }
          const room = await joinRoomAsPlayer(info.gameId, user, {
            roomCode: info.roomCode,
            initialScoreHint: info.initialScore,
          });
          navigate({ view: 'match', gameId: room.id });
          showToast('ok', `Ingresaste a la sala "${room.name}".`);
        }
      } catch (err) {
        showToast('err', err instanceof Error ? err.message : 'No se pudo procesar el QR.');
      }
    },
    [showToast, navigate]
  );

  // Run deferred QR action once signed in
  useEffect(() => {
    if (!profile || !pendingAction || processingPendingRef.current) return;
    processingPendingRef.current = true;
    const actionToRun = pendingAction;
    setPendingAction(null);
    sessionStorage.removeItem(PENDING_ACTION_KEY);
    void executeQrAction(actionToRun, profile).finally(() => {
      processingPendingRef.current = false;
    });
  }, [profile, pendingAction, executeQrAction]);

  const handleCreateRoom = async (config: {
    name: string;
    tcg: TcgId;
    initialScore: number;
    invitedFriendUids: string[];
  }) => {
    if (!profile) return;
    const created = await createGameRoom({
      host: profile,
      ...config,
    });
    navigate({ view: 'match', gameId: created.id });
    showToast('ok', `Sala "${created.name}" creada (#${created.roomCode}).`);
  };

  const handleJoinByCode = async (code: string) => {
    if (!profile) return;
    const info = await findRoomByCode(code);
    if (!info) {
      throw new Error(`No encontramos ninguna sala con el código "${code.toUpperCase()}".`);
    }
    const room = await joinRoomAsPlayer(info.gameId, profile, {
      roomCode: info.roomCode,
      initialScoreHint: info.initialScore,
    });
    navigate({ view: 'match', gameId: room.id });
    showToast('ok', `Unido a "${room.name}".`);
  };

  const handleAcceptInvite = async (invite: RoomInvite) => {
    if (!profile) return;
    try {
      const room = await joinRoomAsPlayer(invite.gameId, profile, {
        roomCode: invite.roomCode,
      });
      navigate({ view: 'match', gameId: room.id });
      showToast('ok', `Te uniste a "${room.name}".`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'No se pudo unir a la sala.');
    }
  };

  const handleOpenGame = async (gameId: string, mode: 'player' | 'assistant' = 'player') => {
    if (!profile) return;
    if (mode === 'assistant') {
      try {
        await pairDeviceAsAssistant({ gameId, user: profile, platform: 'web' });
        navigate({ view: 'assistant', gameId });
      } catch (err) {
        showToast('err', err instanceof Error ? err.message : 'No se pudo abrir el Asistente.');
      }
      return;
    }
    navigate({ view: 'match', gameId });
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-[#FF4655]" />
        <span className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#8B9BB4]">
          INICIALIZANDO ARENA HUD...
        </span>
      </div>
    );
  }

  if (!profile) {
    const banner =
      pendingAction?.type === 'pair'
        ? 'Iniciá sesión con Google (tu misma cuenta del Host u otra) para vincular este celular como Asistente.'
        : pendingAction?.type === 'join'
        ? `Iniciá sesión con Google para entrar a la sala #${pendingAction.roomCode}.`
        : null;
    return <LoginView pendingBanner={banner} />;
  }

  return (
    <>
      {toast && (
        <div className="fixed inset-x-4 top-3 z-[60] mx-auto max-w-md">
          <div
            className={`clip-chamfer-sm font-hud border px-4 py-3 text-center text-xs font-bold uppercase tracking-wider shadow-2xl backdrop-blur ${
              toast.type === 'ok'
                ? 'border-[#10F5B8]/60 bg-[#0F1923]/95 text-[#10F5B8]'
                : 'border-[#FF4655]/60 bg-[#0F1923]/95 text-[#FF4655]'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {route.view === 'dashboard' && (
        <DashboardView
          profile={profile}
          friends={friends}
          friendRequests={friendRequests}
          roomInvites={roomInvites}
          games={games}
          gamesLoaded={gamesLoaded}
          stats={stats}
          onRefresh={handleRefreshDashboard}
          onCreateRoom={handleCreateRoom}
          onJoinByCode={handleJoinByCode}
          onAcceptInvite={handleAcceptInvite}
          onOpenGame={(id, mode) => void handleOpenGame(id, mode)}
          onQrAction={(action) => executeQrAction(action, profile)}
        />
      )}

      {route.view === 'match' && (
        <MatchView
          gameId={route.gameId}
          profile={profile}
          friends={friends}
          onBack={() => navigate({ view: 'dashboard' })}
          onSwitchToAssistant={async () => {
            await pairDeviceAsAssistant({
              gameId: route.gameId,
              user: profile,
              platform: 'web',
            });
            navigate({ view: 'assistant', gameId: route.gameId });
          }}
        />
      )}

      {route.view === 'assistant' && (
        <AssistantView
          gameId={route.gameId}
          profile={profile}
          onExit={() => navigate({ view: 'dashboard' })}
        />
      )}
    </>
  );
}
