import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BatteryCharging,
  Camera,
  CheckCircle2,
  Crosshair,
  Eye,
  Flag,
  Flashlight,
  Loader2,
  Mic,
  MicOff,
  Moon,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FinishGameModal } from '../components/FinishGameModal';
import { acquireWakeLock, playTone, type WakeLockController } from '../lib/device';
import { formatMatchMinute } from '../lib/format';
import { identifyYgoCardFromPhoto, resolveSpokenYgoCardName } from '../services/ai/gemini';
import { extractSpokenCardCommand, type SpokenCardCommand } from '../services/voice/voiceParser';
import {
  claimPlayerTurn,
  finishGameRoom,
  logCardPlay,
  sendAssistantHeartbeat,
  subscribeGameRoom,
} from '../services/db/games';
import { getTcgProvider } from '../services/tcg/registry';
import type { GameRoom, UserProfile } from '../types/tcg';

interface AssistantViewProps {
  gameId: string;
  profile: UserProfile;
  onExit: () => void;
}

type DetectorStage =
  | 'idle'
  | 'moving'
  | 'stabilizing'
  | 'analyzing'
  | 'logged'
  | 'no_card'
  | 'duplicate'
  | 'error';

const SENSITIVITY_CONFIG = {
  low: { sceneDiffMin: 14, motionStill: 8.5, stableMs: 580 },
  medium: { sceneDiffMin: 9.5, motionStill: 11.5, stableMs: 400 },
  high: { sceneDiffMin: 7, motionStill: 15.0, stableMs: 260 },
};

export function AssistantView({ gameId, profile, onExit }: AssistantViewProps) {
  const [room, setRoom] = useState<GameRoom | null>(null);
  const [autoScan, setAutoScan] = useState(true);
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceHeard, setVoiceHeard] = useState('');
  const [voiceSupported] = useState(() => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  });
  const [soundOn, setSoundOn] = useState(true);
  const [sensitivity, setSensitivity] = useState<'low' | 'medium' | 'high'>('medium');
  const [oledSaver, setOledSaver] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [stage, setStage] = useState<DetectorStage>('idle');
  const [statusMessage, setStatusMessage] = useState('STANDBY // APOYÁ UNA CARTA EN LA MIRA');
  const [showFinish, setShowFinish] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wakeLockRef = useRef<WakeLockController | null>(null);

  const roomRef = useRef<GameRoom | null>(null);
  roomRef.current = room;

  const autoScanRef = useRef(autoScan);
  autoScanRef.current = autoScan;
  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;
  const voiceBusyRef = useRef(false);
  const lastVoiceHandledRef = useRef<{ norm: string; at: number } | null>(null);
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  const sensRef = useRef(sensitivity);
  sensRef.current = sensitivity;

  const analyzingRef = useRef(false);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const lastCapturedGrayRef = useRef<Uint8Array | null>(null);
  const motionActiveRef = useRef(false);
  const stillSinceRef = useRef<number | null>(null);
  const lastCardLoggedRef = useRef<{ passcode: string; at: number } | null>(null);

  useEffect(() => {
    const unsub = subscribeGameRoom(gameId, (data) => {
      setRoom(data);
    });
    return () => unsub();
  }, [gameId]);

  useEffect(() => {
    if (!room || room.status === 'finished') return;
    const status = autoScan ? 'scanning' : 'paused';
    void sendAssistantHeartbeat(gameId, status);
    const id = window.setInterval(() => {
      void sendAssistantHeartbeat(gameId, autoScanRef.current ? 'scanning' : 'paused');
    }, 10_000);
    return () => window.clearInterval(id);
  }, [gameId, autoScan, room?.status]);

  useEffect(() => {
    let active = true;
    const lock = async () => {
      const ctrl = await acquireWakeLock();
      if (!active) {
        if (ctrl) await ctrl.release();
        return;
      }
      wakeLockRef.current = ctrl;
      setWakeLockActive(Boolean(ctrl));
    };
    void lock();

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void lock();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
        if (caps?.torch) {
          setTorchSupported(true);
        }
      } catch (err) {
        setCameraError(
          err instanceof Error
            ? `Error al abrir cámara trasera: ${err.message}`
            : 'No se pudo acceder a la cámara del dispositivo.'
        );
      }
    };
    void startCamera();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const sampleCenterGray = useCallback((): Uint8Array | null => {
    const video = videoRef.current;
    const canvas = sampleCanvasRef.current;
    if (!video || !canvas || video.readyState < 2 || !video.videoWidth) return null;

    const size = 64;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    // Sample 90% of full frame so close-up or off-center cards always trigger
    const cropW = video.videoWidth * 0.9;
    const cropH = video.videoHeight * 0.9;
    const sx = (video.videoWidth - cropW) / 2;
    const sy = (video.videoHeight - cropH) / 2;
    ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, size, size);

    const data = ctx.getImageData(0, 0, size, size).data;
    const gray = new Uint8Array(size * size);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      gray[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    }
    return gray;
  }, []);

  const meanAbsDiff = (a: Uint8Array, b: Uint8Array): number => {
    let sum = 0;
    for (let i = 0; i < a.length; i += 1) {
      sum += Math.abs(a[i] - b[i]);
    }
    return sum / a.length;
  };

  const captureAndIdentify = useCallback(
    async (manualForce: boolean) => {
      const currentRoom = roomRef.current;
      const video = videoRef.current;
      const canvas = captureCanvasRef.current;
      if (
        !currentRoom ||
        currentRoom.status === 'finished' ||
        !video ||
        !canvas ||
        analyzingRef.current
      ) {
        return;
      }
      if (video.readyState < 2 || !video.videoWidth) return;

      analyzingRef.current = true;
      setStage('analyzing');
      setStatusMessage('LOCKED // IDENTIFICANDO CON GEMINI IA...');
      if (soundRef.current) playTone('capture');

      try {
        // Send FULL video frame (no edge cropping!) so close-up or tilted cards never lose title/artwork
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const scale = Math.min(1, 1024 / Math.max(vw, vh));
        canvas.width = Math.round(vw * scale);
        canvas.height = Math.round(vh * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas no disponible');
        ctx.drawImage(video, 0, 0, vw, vh, 0, 0, canvas.width, canvas.height);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        const base64 = dataUrl.split(',')[1];
        if (!base64) throw new Error('Imagen vacía');

        const graySnapshot = sampleCenterGray();
        if (graySnapshot) {
          lastCapturedGrayRef.current = graySnapshot;
        }

        const idResult = await identifyYgoCardFromPhoto(base64);

        if (!idResult.detected || (!idResult.passcode && !idResult.nameEn && !idResult.nameEs)) {
          setStage('no_card');
          setStatusMessage(
            idResult.reason || 'SIN TARGET // ACOMODÁ LA CARTA DENTRO DE LA MIRA'
          );
          if (manualForce && soundRef.current) playTone('error');
          return;
        }

        setStatusMessage(
          `YGOPRODECK // ${(idResult.nameEs || idResult.nameEn || idResult.passcode || '').toUpperCase()}`
        );
        const provider = getTcgProvider(currentRoom.tcg);
        const officialCard = await provider.lookupCard({
          passcode: idResult.passcode,
          nameEn: idResult.nameEn,
          nameEs: idResult.nameEs,
        });

        if (!officialCard) {
          setStage('error');
          setStatusMessage(
            `NO HALLADA: "${idResult.nameEn || idResult.nameEs}" — INTENTÁ OTRA VEZ`
          );
          if (soundRef.current) playTone('error');
          return;
        }

        const last = lastCardLoggedRef.current;
        if (
          !manualForce &&
          last &&
          last.passcode === officialCard.passcode &&
          Date.now() - last.at < 12_000
        ) {
          setStage('duplicate');
          setStatusMessage(`DUPLICADO EVITADO // ${officialCard.nameEs.toUpperCase()}`);
          return;
        }

        await logCardPlay({
          room: currentRoom,
          card: officialCard,
          source: 'scanner',
          confidence: idResult.confidence,
        });

        lastCardLoggedRef.current = { passcode: officialCard.passcode, at: Date.now() };
        setStage('logged');
        setStatusMessage(`REGISTRADA // ${officialCard.nameEs.toUpperCase()}`);
        if (soundRef.current) playTone('success');
      } catch (err) {
        setStage('error');
        setStatusMessage(
          err instanceof Error ? `ERROR // ${err.message}` : 'ERROR AL ESCANEAR CARTA'
        );
        if (soundRef.current) playTone('error');
      } finally {
        analyzingRef.current = false;
        window.setTimeout(() => {
          if (!analyzingRef.current) {
            setStage('idle');
            setStatusMessage('STANDBY // ESPERANDO SIGUIENTE CARTA');
          }
        }, 2600);
      }
    },
    [sampleCenterGray]
  );

  const handleVoiceCommand = useCallback(async (cmd: SpokenCardCommand) => {
    const currentRoom = roomRef.current;
    if (!currentRoom || currentRoom.status === 'finished' || voiceBusyRef.current) {
      return;
    }

    const norm =
      cmd.type === 'passTurn' ? '__PASS_TURN__' : cmd.cardQuery.toLowerCase();
    const cooldownMs = cmd.type === 'passTurn' ? 4_000 : 8_000;
    const lastV = lastVoiceHandledRef.current;
    if (lastV && lastV.norm === norm && Date.now() - lastV.at < cooldownMs) {
      return;
    }
    lastVoiceHandledRef.current = { norm, at: Date.now() };

    if (cmd.type === 'passTurn') {
      voiceBusyRef.current = true;
      try {
        const nextSlot =
          !currentRoom.players.p2 ||
          currentRoom.status === 'lobby' ||
          !currentRoom.turnState.activeSlot
            ? 'p1'
            : currentRoom.turnState.activeSlot === 'p1'
            ? 'p2'
            : 'p1';
        const soloNext = !currentRoom.players.p2 && currentRoom.status === 'active';
        await claimPlayerTurn(currentRoom, nextSlot, soloNext);
        const nextName =
          nextSlot === 'p1'
            ? currentRoom.players.p1.displayName
            : currentRoom.players.p2?.displayName || currentRoom.players.p1.displayName;
        setStage('logged');
        setStatusMessage(
          `⏱ TURNO PASADO POR VOZ → ${nextSlot.toUpperCase()} · ${nextName.toUpperCase()}`
        );
        setVoiceHeard('');
        if (soundRef.current) playTone('turn');
      } finally {
        voiceBusyRef.current = false;
      }
      return;
    }

    voiceBusyRef.current = true;
    setStage('analyzing');
    setStatusMessage(
      `VOZ (${cmd.trigger.toUpperCase()}) // BUSCANDO "${cmd.cardQuery.toUpperCase()}"...`
    );
    if (soundRef.current) playTone('capture');

    try {
      const provider = getTcgProvider(currentRoom.tcg);
      let officialCard = await provider.lookupCard({
        nameEn: cmd.cardQuery,
      });

      if (!officialCard) {
        const resolved = await resolveSpokenYgoCardName(cmd.cardQuery);
        if (resolved.matched && resolved.nameEn) {
          officialCard = await provider.lookupCard({
            nameEn: resolved.nameEn,
          });
        }
      }

      if (!officialCard) {
        setStage('no_card');
        setStatusMessage(`VOZ // NO ENCONTRÉ "${cmd.cardQuery.toUpperCase()}"`);
        if (soundRef.current) playTone('error');
        return;
      }

      const last = lastCardLoggedRef.current;
      if (last && last.passcode === officialCard.passcode && Date.now() - last.at < 12_000) {
        setStage('duplicate');
        setStatusMessage(`YA REGISTRADA // ${officialCard.nameEn.toUpperCase()}`);
        return;
      }

      await logCardPlay({
        room: currentRoom,
        card: officialCard,
        source: 'voice',
        confidence: 'high',
      });

      lastCardLoggedRef.current = { passcode: officialCard.passcode, at: Date.now() };
      setStage('logged');
      setStatusMessage(`VOZ REGISTRADA // ${officialCard.nameEn.toUpperCase()}`);
      setVoiceHeard('');
      if (soundRef.current) playTone('success');
    } catch (err) {
      setStage('error');
      setStatusMessage(
        err instanceof Error ? `ERROR VOZ // ${err.message}` : 'ERROR AL RECONOCER POR VOZ'
      );
      if (soundRef.current) playTone('error');
    } finally {
      voiceBusyRef.current = false;
      window.setTimeout(() => {
        if (!analyzingRef.current && !voiceBusyRef.current) {
          setStage('idle');
          setStatusMessage(
            voiceOnRef.current
              ? 'LISTO // CÁMARA O VOZ ("INVOCO..." / "ACTIVO...")'
              : 'STANDBY // ESPERANDO SIGUIENTE CARTA'
          );
        }
      }, 2600);
    }
  }, []);

  // Continuous Web Speech API listener when Voice Mode is enabled
  useEffect(() => {
    if (!voiceOn || !voiceSupported) {
      setVoiceHeard('');
      return;
    }

    interface SimpleSpeechResult {
      isFinal: boolean;
      0: { transcript: string };
    }
    interface SimpleSpeechEvent {
      resultIndex: number;
      results: ArrayLike<SimpleSpeechResult>;
    }
    interface SimpleSpeechRecognition {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: ((ev: SimpleSpeechEvent) => void) | null;
      onerror: ((ev: { error: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SimpleSpeechRecognition;
      webkitSpeechRecognition?: new () => SimpleSpeechRecognition;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    let active = true;
    let restartTimer: number | null = null;
    const rec = new Ctor();
    rec.lang = 'es-AR';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      if (!active || voiceBusyRef.current) return;
      let latest = '';
      let isFinal = false;
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const item = ev.results[i];
        latest += item[0]?.transcript || '';
        if (item.isFinal) isFinal = true;
      }
      const trimmed = latest.trim();
      if (!trimmed) return;
      setVoiceHeard(trimmed);

      if (isFinal) {
        const cmd = extractSpokenCardCommand(trimmed);
        if (cmd) {
          void handleVoiceCommand(cmd);
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        active = false;
        setVoiceOn(false);
        setStatusMessage('PERMISO DE MICRÓFONO DENEGADO');
      }
    };

    rec.onend = () => {
      if (active && voiceOnRef.current && roomRef.current?.status !== 'finished') {
        restartTimer = window.setTimeout(() => {
          if (active && voiceOnRef.current) {
            try {
              rec.start();
            } catch {
              // Ignore already-started
            }
          }
        }, 650);
      }
    };

    try {
      rec.start();
    } catch {
      // Ignore start error
    }

    return () => {
      active = false;
      if (restartTimer != null) window.clearTimeout(restartTimer);
      try {
        rec.stop();
      } catch {
        // Ignore stop error
      }
    };
  }, [voiceOn, voiceSupported, handleVoiceCommand]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!autoScanRef.current || analyzingRef.current) return;
      if (!roomRef.current || roomRef.current.status === 'finished') return;

      const gray = sampleCenterGray();
      if (!gray) return;

      const cfg = SENSITIVITY_CONFIG[sensRef.current];
      const prev = prevGrayRef.current;
      prevGrayRef.current = gray;
      if (!prev) return;

      const motion = meanAbsDiff(gray, prev);
      const baseline = lastCapturedGrayRef.current;
      const sceneChanged = baseline === null || meanAbsDiff(gray, baseline) >= cfg.sceneDiffMin;

      if (!sceneChanged) {
        stillSinceRef.current = null;
        if (motionActiveRef.current) {
          motionActiveRef.current = false;
          setStage('idle');
          setStatusMessage('STANDBY // ESPERANDO SIGUIENTE CARTA');
        }
        return;
      }

      if (motion > cfg.motionStill) {
        motionActiveRef.current = true;
        stillSinceRef.current = null;
        setStage('moving');
        setStatusMessage('CAMBIO DETECTADO // MANTENÉ UN INSTANTE');
        return;
      }

      const nowTs = Date.now();
      if (!stillSinceRef.current) {
        stillSinceRef.current = nowTs;
        motionActiveRef.current = true;
        setStage('stabilizing');
        setStatusMessage('ENFOCANDO OBJETIVO...');
        return;
      }
      if (nowTs - stillSinceRef.current >= cfg.stableMs) {
        motionActiveRef.current = false;
        stillSinceRef.current = null;
        void captureAndIdentify(false);
      }
    }, 250);

    return () => window.clearInterval(id);
  }, [sampleCenterGray, captureAndIdentify]);

  const recentCards = useMemo(() => {
    if (!room?.events) return [];
    return Object.values(room.events)
      .filter((e) => e.kind === 'card' && e.card)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 3);
  }, [room?.events]);

  const activePlayerName =
    room?.turnState.activeSlot === 'p1'
      ? room.players.p1.displayName
      : room?.turnState.activeSlot === 'p2' && room.players.p2
      ? room.players.p2.displayName
      : 'TURNO LIBRE';

  const bracketColor =
    stage === 'logged'
      ? 'border-[#10F5B8]'
      : stage === 'analyzing'
      ? 'border-[#F5B731]'
      : stage === 'stabilizing'
      ? 'border-[#00D1FF]'
      : stage === 'moving'
      ? 'border-[#FF4655]'
      : 'border-[#ECE8E1]/80';

  if (room?.status === 'finished') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <CheckCircle2 className="h-12 w-12 text-[#10F5B8]" />
        <h2 className="font-display mt-3 text-3xl font-black uppercase text-[#ECE8E1]">
          PARTIDA FINALIZADA
        </h2>
        <p className="mt-1 text-xs text-[#8B9BB4]">
          El escáner de &quot;{room.name}&quot; se detuvo automáticamente y el historial quedó archivado.
        </p>
        <button
          type="button"
          onClick={onExit}
          className="clip-chamfer-sm font-hud mt-5 bg-[#FF4655] px-6 py-3 text-xs font-bold uppercase tracking-widest text-[#ECE8E1]"
        >
          VOLVER AL INICIO
        </button>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-[#0A1017] text-[#ECE8E1]">
      <canvas ref={sampleCanvasRef} className="hidden" />
      <canvas ref={captureCanvasRef} className="hidden" />

      {/* Top Tactical HUD */}
      <header className="z-20 flex items-center justify-between gap-2 border-b border-[#ECE8E1]/12 bg-[#0F1923]/95 px-3 py-2.5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onExit}
            className="border border-[#ECE8E1]/15 bg-[#0A1017] p-2 text-[#8B9BB4] hover:text-[#ECE8E1]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="bg-[#10F5B8] px-1.5 py-0.5 font-mono-tech text-[9px] font-black uppercase text-[#0A1017]">
                SCANNER
              </span>
              <span className="font-display truncate text-lg font-extrabold uppercase text-[#ECE8E1]">
                {room?.name || 'CONECTANDO...'}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono-tech text-[10px] uppercase text-[#8B9BB4]">
              <span>
                T{String(room?.turnState.turnNumber || 1).padStart(2, '0')} // {activePlayerName}
              </span>
              {wakeLockActive && (
                <span className="inline-flex items-center gap-0.5 text-[#10F5B8]">
                  <BatteryCharging className="h-3 w-3" />
                  AWAKE
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOledSaver(true)}
            title="Modo ahorro OLED (pantalla negra sin pausar cámara)"
            className="border border-[#ECE8E1]/15 bg-[#0A1017] p-2 text-[#8B9BB4] hover:border-[#F5B731] hover:text-[#F5B731]"
          >
            <Moon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowFinish(true)}
            title="Finalizar sala"
            className="font-hud inline-flex items-center gap-1 border border-[#FF4655]/50 bg-[#FF4655]/15 px-2.5 py-2 text-xs font-bold uppercase text-[#FF4655]"
          >
            <Flag className="h-4 w-4" />
            <span className="hidden sm:inline">FIN</span>
          </button>
        </div>
      </header>

      {/* Camera Tactical Reticle */}
      <div className="relative flex-1 overflow-hidden bg-black">
        {cameraError ? (
          <div className="flex h-full min-h-[320px] items-center justify-center p-6 text-center">
            <div className="max-w-sm border-l-2 border-[#FF4655] bg-[#FF4655]/15 p-4 text-xs text-[#ECE8E1]">
              {cameraError}
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full min-h-[340px] w-full object-cover"
            />

            {/* Yu-Gi-Oh! 59:86 Target Reticle with Valorant Corner Brackets */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
              <div className="relative aspect-[59/86] w-56 max-w-[68vw] border border-[#ECE8E1]/20 sm:w-64">
                <span className={`absolute -left-1 -top-1 h-7 w-7 border-l-[3px] border-t-[3px] transition-colors ${bracketColor}`} />
                <span className={`absolute -right-1 -top-1 h-7 w-7 border-r-[3px] border-t-[3px] transition-colors ${bracketColor}`} />
                <span className={`absolute -bottom-1 -left-1 h-7 w-7 border-b-[3px] border-l-[3px] transition-colors ${bracketColor}`} />
                <span className={`absolute -bottom-1 -right-1 h-7 w-7 border-b-[3px] border-r-[3px] transition-colors ${bracketColor}`} />

                {/* Center crosshair tick */}
                <Crosshair className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-[#ECE8E1]/35" />

                {autoScan && stage !== 'analyzing' && (
                  <div className="animate-scanline absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-[#10F5B8] to-transparent shadow-[0_0_12px_#10F5B8]" />
                )}

                {stage === 'analyzing' && (
                  <div className="flex h-full w-full items-center justify-center bg-[#0A1017]/55 backdrop-blur-[1px]">
                    <Loader2 className="h-10 w-10 animate-spin text-[#F5B731]" />
                  </div>
                )}
              </div>

              {/* Tactical Telemetry Pill */}
              <div className="mt-4 flex items-center gap-2 border border-[#ECE8E1]/20 bg-[#0A1017]/90 px-4 py-1.5 font-mono-tech text-[11px] font-bold uppercase tracking-wider text-[#ECE8E1] shadow-xl backdrop-blur">
                <span
                  className={`h-2 w-2 ${
                    stage === 'logged'
                      ? 'bg-[#10F5B8]'
                      : stage === 'analyzing'
                      ? 'animate-ping bg-[#F5B731]'
                      : stage === 'error'
                      ? 'bg-[#FF4655]'
                      : 'bg-[#00D1FF]'
                  }`}
                />
                <span>{statusMessage}</span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="z-20 space-y-3 border-t border-[#ECE8E1]/12 bg-[#0F1923] p-4">
        {voiceOn && (
          <div className="flex items-center gap-2 border border-[#00D1FF]/45 bg-[#00D1FF]/12 px-3 py-2 font-mono-tech text-[11px] uppercase text-[#66E3FF]">
            <Mic className="h-3.5 w-3.5 shrink-0 animate-pulse text-[#00D1FF]" />
            <span className="truncate">
              {voiceHeard
                ? `“${voiceHeard}”`
                : 'ESCUCHANDO // "INVOCO...", "ACTIVO..." O "PASO"'}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={stage === 'analyzing' || Boolean(cameraError)}
            onClick={() => void captureAndIdentify(true)}
            className="clip-chamfer-sm font-hud flex flex-1 items-center justify-center gap-2 bg-[#FF4655] px-3 py-3.5 text-xs font-bold uppercase tracking-widest text-[#ECE8E1] shadow-lg shadow-[#FF4655]/25 transition active:scale-[0.98] disabled:opacity-45 sm:text-sm"
          >
            {stage === 'analyzing' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Camera className="h-5 w-5" />
            )}
            CAPTURAR
          </button>

          <button
            type="button"
            disabled={!voiceSupported}
            title={
              voiceSupported
                ? 'Activar reconocimiento por voz ("Invoco..." / "Activo...")'
                : 'Tu navegador no soporta Web Speech API (usá Chrome/Edge o la APK Android)'
            }
            onClick={() => setVoiceOn((v) => !v)}
            className={`clip-chamfer-sm font-hud inline-flex items-center gap-1.5 border px-3 py-3.5 text-xs font-bold uppercase transition disabled:opacity-40 ${
              voiceOn
                ? 'border-[#00D1FF] bg-[#00D1FF]/18 text-[#00D1FF]'
                : 'border-[#ECE8E1]/15 bg-[#0A1017] text-[#8B9BB4]'
            }`}
          >
            {voiceOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            VOZ {voiceOn ? 'ON' : ''}
          </button>

          <button
            type="button"
            onClick={() => setAutoScan((v) => !v)}
            className={`clip-chamfer-sm font-hud inline-flex items-center gap-1.5 border px-3 py-3.5 text-xs font-bold uppercase transition ${
              autoScan
                ? 'border-[#10F5B8]/60 bg-[#10F5B8]/15 text-[#10F5B8]'
                : 'border-[#ECE8E1]/15 bg-[#0A1017] text-[#8B9BB4]'
            }`}
          >
            {autoScan ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            AUTO {autoScan ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSoundOn((v) => !v)}
              className="font-hud inline-flex items-center gap-1 border border-[#ECE8E1]/15 bg-[#0A1017] px-2.5 py-1.5 text-[11px] font-bold uppercase text-[#ECE8E1]"
            >
              {soundOn ? (
                <Volume2 className="h-3.5 w-3.5 text-[#10F5B8]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#8B9BB4]" />
              )}
              BEEP
            </button>
            {torchSupported && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                className={`font-hud inline-flex items-center gap-1 border px-2.5 py-1.5 text-[11px] font-bold uppercase ${
                  torchOn
                    ? 'border-[#F5B731] bg-[#F5B731]/20 text-[#F5B731]'
                    : 'border-[#ECE8E1]/15 bg-[#0A1017] text-[#8B9BB4]'
                }`}
              >
                <Flashlight className="h-3.5 w-3.5" />
                LUZ
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 font-mono-tech">
            <span className="text-[10px] uppercase text-[#8B9BB4]">SENS //</span>
            {(['low', 'medium', 'high'] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setSensitivity(level)}
                className={`px-2 py-1 text-[10px] font-bold uppercase ${
                  sensitivity === level
                    ? 'bg-[#F5B731] text-[#0A1017]'
                    : 'bg-[#0A1017] text-[#8B9BB4]'
                }`}
              >
                {level === 'low' ? 'BAJA' : level === 'medium' ? 'MEDIA' : 'ALTA'}
              </button>
            ))}
          </div>
        </div>

        {recentCards.length > 0 && (
          <div className="space-y-1 border-t border-[#ECE8E1]/10 pt-2">
            <div className="font-mono-tech text-[9px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
              ÚLTIMAS ENVIADAS A LA SALA
            </div>
            <div className="flex gap-2 overflow-x-auto pb-0.5">
              {recentCards.map((ev) => (
                <div
                  key={ev.id}
                  className="flex shrink-0 items-center gap-2 border border-[#ECE8E1]/12 bg-[#0A1017] px-2.5 py-1.5 text-xs"
                >
                  {ev.card?.imageSmallUrl && (
                    <img
                      src={ev.card.imageSmallUrl}
                      alt={ev.card.nameEn}
                      className="h-8 w-6 object-cover"
                    />
                  )}
                  <div className="max-w-[140px]">
                    <div className="font-hud truncate text-xs font-bold uppercase text-[#ECE8E1]">
                      {ev.card?.nameEs}
                    </div>
                    <div className="font-mono-tech text-[10px] text-[#F5B731]">
                      {formatMatchMinute(ev.matchElapsedSec)} // T{ev.turnNumber}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* OLED Stealth Saver Overlay */}
      {oledSaver && (
        <button
          type="button"
          onClick={() => setOledSaver(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black p-6 text-center"
        >
          <div className="h-3 w-3 animate-pulse bg-[#10F5B8] shadow-[0_0_12px_#10F5B8]" />
          <p className="font-hud mt-4 text-sm font-bold uppercase tracking-widest text-[#8B9BB4]">
            {voiceOn
              ? 'MODO STEALTH OLED // CÁMARA + VOZ ACTIVOS'
              : 'MODO STEALTH OLED // ESCÁNER ACTIVO'}
          </p>
          {voiceOn && voiceHeard && (
            <p className="font-mono-tech mt-1 text-[11px] text-[#00D1FF]/80">
              🎙 “{voiceHeard}”
            </p>
          )}
          <p className="font-mono-tech mt-1 text-[11px] uppercase text-[#8B9BB4]/60">
            {statusMessage}
          </p>
          <span className="font-mono-tech mt-8 inline-flex items-center gap-1.5 border border-[#ECE8E1]/15 px-3 py-1 text-[10px] uppercase text-[#8B9BB4]">
            <Eye className="h-3.5 w-3.5" />
            TOCAR PARA VOLVER A LA MIRA
          </span>
        </button>
      )}

      {showFinish && room && (
        <FinishGameModal
          room={room}
          roleLabel="Asistente"
          onConfirm={(winner, endReason) =>
            finishGameRoom({
              room,
              endedByUid: profile.uid,
              endedByRole: 'assistant',
              winner,
              endReason,
            })
          }
          onClose={() => setShowFinish(false)}
        />
      )}
    </div>
  );
}
