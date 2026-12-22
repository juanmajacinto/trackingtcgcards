import { useState } from 'react';
import {
  ArrowLeftRight,
  ExternalLink,
  Gavel,
  Loader2,
  Pencil,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatMatchMinute } from '../lib/format';
import type { CardData, GameRoom, MatchEvent, PlayerSlotKey, UserProfile } from '../types/tcg';
import { ManualCardModal } from './ManualCardModal';

interface CardDetailModalProps {
  room: GameRoom;
  event: MatchEvent;
  user: UserProfile;
  readOnly?: boolean;
  onTogglePlayer: (slot: PlayerSlotKey | 'unknown') => Promise<void>;
  onReplaceCard: (newCard: CardData) => Promise<void>;
  onRetryAi?: () => Promise<void>;
  onAnalyzeContext?: () => Promise<void>;
  onDeleteEvent: () => Promise<void>;
  onAskJudge: (question: string) => Promise<void>;
  onClose: () => void;
}

export function CardDetailModal({
  room,
  event,
  readOnly = false,
  onTogglePlayer,
  onReplaceCard,
  onRetryAi,
  onAnalyzeContext,
  onDeleteEvent,
  onAskJudge,
  onClose,
}: CardDetailModalProps) {
  const card = event.card;
  const [langTab, setLangTab] = useState<'es' | 'en'>('es');
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [retryingAi, setRetryingAi] = useState(false);
  const [analyzingCtx, setAnalyzingCtx] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [showReplace, setShowReplace] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!card) return null;

  const judgeThread = Object.values(event.judgeMessages || {}).sort(
    (a, b) => a.timestamp - b.timestamp
  );

  const playedByLabel =
    event.playedBySlot === 'p1'
      ? room.players.p1.displayName
      : event.playedBySlot === 'p2' && room.players.p2
      ? room.players.p2.displayName
      : 'Sin asignar';

  const cyclePlayer = async () => {
    if (readOnly) return;
    if (event.playedBySlot === 'p1') {
      await onTogglePlayer(room.players.p2 ? 'p2' : 'unknown');
    } else if (event.playedBySlot === 'p2') {
      await onTogglePlayer('p1');
    } else {
      await onTogglePlayer('p1');
    }
  };

  const handleSendQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || asking) return;
    const q = question.trim();
    setAsking(true);
    setAskError(null);
    setQuestion('');
    try {
      await onAskJudge(q);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'No se pudo consultar al Juez IA.');
      setQuestion(q);
    } finally {
      setAsking(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await onDeleteEvent();
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0A1017]/90 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        className={`clip-chamfer hud-surface flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden border-t-4 shadow-2xl ${
          event.playedBySlot === 'p1'
            ? 'border-t-[#2563EB]'
            : event.playedBySlot === 'p2'
            ? 'border-t-[#00D1FF]'
            : 'border-t-[#F5B731]'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#ECE8E1]/12 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[10px] font-bold uppercase">
              <span className="bg-[#F5B731]/20 px-2 py-0.5 text-[#F5B731]">
                {formatMatchMinute(event.matchElapsedSec)}
              </span>
              <span className="bg-[#16222E] px-2 py-0.5 text-[#ECE8E1]">
                TURNO {String(event.turnNumber || 1).padStart(2, '0')}
              </span>
              {event.corrected && (
                <span className="bg-[#00D1FF]/20 px-2 py-0.5 text-[#00D1FF]">CORREGIDA</span>
              )}
            </div>
            <h3 className="font-display mt-1 truncate text-2xl font-black uppercase text-[#ECE8E1]">
              {card.nameEn || card.nameEs}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#ECE8E1]/15 p-1.5 text-[#8B9BB4] hover:border-[#FF4655] hover:text-[#ECE8E1]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Card visual + metadata */}
          <div className="flex flex-col gap-4 sm:flex-row">
            {card.imageUrl && (
              <div className="relative mx-auto w-44 shrink-0 sm:mx-0">
                <span className="pointer-events-none absolute -left-1 -top-1 h-4 w-4 border-l-2 border-t-2 border-[#F5B731]" />
                <span className="pointer-events-none absolute -bottom-1 -right-1 h-4 w-4 border-b-2 border-r-2 border-[#FF4655]" />
                <img
                  src={card.imageUrl}
                  alt={card.nameEn}
                  className="w-full border border-[#ECE8E1]/20 shadow-2xl shadow-black/70"
                />
              </div>
            )}

            <div className="flex-1 space-y-3">
              {/* Who played */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border px-3 py-2 ${
                  event.playedBySlot === 'p1'
                    ? 'border-[#3B82F6]/50 bg-[#1D4ED8]/20'
                    : event.playedBySlot === 'p2'
                    ? 'border-[#00D1FF]/50 bg-[#00D1FF]/15'
                    : 'border-[#F5B731]/40 bg-[#16222E]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs text-[#ECE8E1]/80">
                  <span>JUGADA POR:</span>
                  <span
                    className={`font-hud px-2 py-0.5 text-xs font-black uppercase ${
                      event.playedBySlot === 'p1'
                        ? 'bg-[#1D4ED8] text-[#ECE8E1]'
                        : event.playedBySlot === 'p2'
                        ? 'bg-[#00D1FF] text-[#0A1017]'
                        : 'bg-[#F5B731]/25 text-[#F5B731]'
                    }`}
                  >
                    {event.playedBySlot === 'p1'
                      ? 'P1 · '
                      : event.playedBySlot === 'p2'
                      ? 'P2 · '
                      : ''}
                    {playedByLabel}
                  </span>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => void cyclePlayer()}
                    className="font-hud inline-flex items-center gap-1 border border-[#ECE8E1]/20 bg-[#0A1017] px-2.5 py-1 text-[11px] font-bold uppercase text-[#ECE8E1] hover:border-[#F5B731]"
                  >
                    <ArrowLeftRight className="h-3 w-3" />
                    CAMBIAR
                  </button>
                )}
              </div>

              {/* Stats */}
              <div className="flex flex-wrap gap-1.5 font-mono-tech text-[11px]">
                <span className="bg-[#F5B731]/15 px-2.5 py-1 font-bold text-[#F5B731]">
                  {card.type}
                </span>
                {card.attribute && (
                  <span className="bg-[#16222E] px-2.5 py-1 text-[#ECE8E1]">
                    {card.attribute}
                  </span>
                )}
                {card.race && (
                  <span className="bg-[#16222E] px-2.5 py-1 text-[#ECE8E1]">{card.race}</span>
                )}
                {card.level != null && (
                  <span className="bg-[#00D1FF]/15 px-2.5 py-1 font-bold text-[#00D1FF]">
                    ★ {card.level}
                  </span>
                )}
                {card.atk != null && (
                  <span className="bg-[#FF4655]/15 px-2.5 py-1 font-bold text-[#FF4655]">
                    ATK {card.atk} / DEF {card.def ?? '?'}
                  </span>
                )}
              </div>

              {/* Official Links */}
              <div className="flex flex-wrap gap-2">
                <a
                  href={card.officialUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-hud inline-flex items-center gap-1.5 border border-[#00D1FF]/45 bg-[#00D1FF]/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#00D1FF] hover:bg-[#00D1FF]/20"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  YGOPRODECK
                </a>
                {card.extraUrl && (
                  <a
                    href={card.extraUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-hud inline-flex items-center gap-1.5 border border-[#ECE8E1]/20 bg-[#16222E] px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#ECE8E1] hover:border-[#ECE8E1]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    KONAMI DB (ES)
                  </a>
                )}
              </div>

              {/* Correction / Delete */}
              {!readOnly && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowReplace(true)}
                    className="font-hud inline-flex items-center gap-1.5 border border-[#ECE8E1]/15 bg-[#0A1017] px-3 py-1.5 text-xs font-bold uppercase text-[#8B9BB4] hover:border-[#F5B731] hover:text-[#F5B731]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    CORREGIR
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDelete()}
                    className="font-hud inline-flex items-center gap-1.5 border border-[#FF4655]/35 bg-[#FF4655]/10 px-3 py-1.5 text-xs font-bold uppercase text-[#FF4655] hover:bg-[#FF4655]/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deleting ? '...' : 'ELIMINAR'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Cached Reusable Spanish Card Summary (0 Gemini calls on repeat plays!) */}
          <div className="border-l-2 border-l-[#F5B731] bg-[#16222E]/90 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono-tech flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#F5B731]">
                <Sparkles className="h-3.5 w-3.5" />
                RESUMEN OFICIAL EN ESPAÑOL (CACHÉ)
              </div>
              {onRetryAi && event.aiStatus !== 'ready' && !retryingAi && (
                <button
                  type="button"
                  onClick={async () => {
                    setRetryingAi(true);
                    try {
                      await onRetryAi();
                    } finally {
                      setRetryingAi(false);
                    }
                  }}
                  className="font-mono-tech border border-[#00D1FF]/40 bg-[#00D1FF]/10 px-2 py-0.5 text-[10px] font-bold uppercase text-[#00D1FF] hover:bg-[#00D1FF]/20"
                >
                  REINTENTAR ↻
                </button>
              )}
            </div>
            {event.aiStatus === 'pending' || retryingAi ? (
              <div className="mt-2 flex items-center gap-2 text-sm text-[#ECE8E1]">
                <Loader2 className="h-4 w-4 animate-spin text-[#F5B731]" />
                Generando resumen oficial (se guarda en caché)...
              </div>
            ) : (
              <div className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#ECE8E1]">
                {event.aiExplanationEs || 'Sin explicación generada todavía.'}
              </div>
            )}

            {/* On-demand Match Context AI — called ONLY when explicitly requested */}
            {onAnalyzeContext && (
              <div className="mt-3 border-t border-[#ECE8E1]/10 pt-3">
                {event.aiContextStatus === 'ready' && event.aiContextEs ? (
                  <div className="space-y-1">
                    <div className="font-mono-tech text-[10px] font-bold uppercase tracking-widest text-[#10F5B8]">
                      ✦ CONTEXTO DE ESTE DUELO
                    </div>
                    <div className="whitespace-pre-wrap text-xs leading-relaxed text-[#ECE8E1]/90">
                      {event.aiContextEs}
                    </div>
                  </div>
                ) : event.aiContextStatus === 'pending' || analyzingCtx ? (
                  <div className="flex items-center gap-2 font-mono-tech text-[11px] text-[#10F5B8]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ANALIZANDO EN CONTEXTO DEL TURNO Y CARTAS EN MESA...
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {event.aiContextStatus === 'error' && event.aiContextEs && (
                      <p className="text-xs text-[#FF8A93]">{event.aiContextEs}</p>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        setAnalyzingCtx(true);
                        try {
                          await onAnalyzeContext();
                        } finally {
                          setAnalyzingCtx(false);
                        }
                      }}
                      className="font-hud inline-flex items-center gap-1.5 border border-[#10F5B8]/45 bg-[#10F5B8]/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#10F5B8] hover:bg-[#10F5B8]/20"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      ANALIZAR EN CONTEXTO DE ESTE DUELO
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Official Card Text (Inter font for crisp PSCT readability) */}
          <div className="border border-[#ECE8E1]/12 bg-[#0A1017]/80 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
                {card.descEs !== card.descEn
                  ? 'TEXTO OFICIAL DE LA CARTA'
                  : 'TEXTO OFICIAL PSCT (YGOPRODECK — EN)'}
              </span>
              {card.descEs !== card.descEn && (
                <div className="flex border border-[#ECE8E1]/15 bg-[#0F1923] p-0.5 font-hud text-[11px] font-bold uppercase">
                  <button
                    type="button"
                    onClick={() => setLangTab('es')}
                    className={`px-2 py-0.5 ${
                      langTab === 'es' ? 'bg-[#F5B731] text-[#0A1017]' : 'text-[#8B9BB4]'
                    }`}
                  >
                    ES
                  </button>
                  <button
                    type="button"
                    onClick={() => setLangTab('en')}
                    className={`px-2 py-0.5 ${
                      langTab === 'en' ? 'bg-[#F5B731] text-[#0A1017]' : 'text-[#8B9BB4]'
                    }`}
                  >
                    EN
                  </button>
                </div>
              )}
            </div>
            <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-[#ECE8E1]/90">
              {card.descEs !== card.descEn && langTab === 'es' ? card.descEs : card.descEn}
            </p>
          </div>

          {/* Synchronized Judge Q&A */}
          <div className="border border-[#F5B731]/35 bg-[#0F1923] p-4">
            <div className="font-mono-tech flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#F5B731]">
              <Gavel className="h-3.5 w-3.5" />
              JUEZ OFICIAL IA // SINCRONIZADO PARA AMBOS
            </div>

            {judgeThread.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                {judgeThread.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 text-sm ${
                      msg.role === 'user'
                        ? 'ml-6 border-r-2 border-r-[#00D1FF] bg-[#16222E] text-[#ECE8E1]'
                        : 'mr-4 border-l-2 border-l-[#F5B731] bg-[#0A1017] text-[#ECE8E1]'
                    }`}
                  >
                    <div className="font-mono-tech mb-1 text-[10px] font-bold uppercase text-[#8B9BB4]">
                      {msg.role === 'user' ? msg.authorName || 'JUGADOR' : '⚖️ JUEZ IA'}
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[#8B9BB4]">
                Ej: &quot;¿Puedo activarla en el turno rival?&quot;, &quot;¿Niega o solo destruye?&quot;, &quot;¿Se encadena a la carta anterior?&quot;
              </p>
            )}

            {askError && (
              <div className="mt-2 border-l-2 border-[#FF4655] bg-[#FF4655]/15 px-3 py-2 text-xs text-[#ECE8E1]">
                {askError}
              </div>
            )}

            <form onSubmit={handleSendQuestion} className="mt-3 flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={asking}
                placeholder="Consultá una regla sobre esta jugada..."
                className="flex-1 border border-[#ECE8E1]/15 bg-[#0A1017] px-3.5 py-2.5 text-sm text-[#ECE8E1] outline-none focus:border-[#F5B731]"
              />
              <button
                type="submit"
                disabled={asking || !question.trim()}
                className="clip-chamfer-sm inline-flex items-center justify-center bg-[#F5B731] px-4 py-2.5 text-[#0A1017] transition hover:brightness-110 disabled:opacity-40"
              >
                {asking ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </form>
          </div>
        </div>
      </div>

      {showReplace && (
        <ManualCardModal
          tcg={room.tcg}
          title="CORREGIR CARTA ESCANEADA"
          subtitle="Buscá la carta correcta para actualizar el log y regenerar el análisis IA."
          onSelect={async (newCard) => {
            await onReplaceCard(newCard);
          }}
          onClose={() => setShowReplace(false)}
        />
      )}
    </div>
  );
}
