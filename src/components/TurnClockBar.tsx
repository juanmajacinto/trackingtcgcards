import { useEffect, useState } from 'react';
import { ArrowRightLeft, Clock, Play, Timer } from 'lucide-react';
import { playTone } from '../lib/device';
import { formatMsClock, formatSeconds } from '../lib/format';
import { TCG_CATALOG } from '../services/tcg/registry';
import type { GameRoom, PlayerSlotKey, TurnPhase } from '../types/tcg';

interface TurnClockBarProps {
  room: GameRoom;
  mySlot: PlayerSlotKey | null;
  onClaimTurn: (slot: PlayerSlotKey, allowSoloNext?: boolean) => Promise<void>;
  onChangePhase: (phase: TurnPhase) => Promise<void>;
}

export function TurnClockBar({
  room,
  mySlot,
  onClaimTurn,
  onChangePhase,
}: TurnClockBarProps) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const tcgCfg = TCG_CATALOG[room.tcg] || TCG_CATALOG.yugioh;

  useEffect(() => {
    if (room.status !== 'active') return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [room.status]);

  const activeSlot = room.turnState.activeSlot;
  const liveDeltaMs =
    room.status === 'active' && room.turnState.turnStartedAt
      ? Math.max(0, now - room.turnState.turnStartedAt)
      : 0;

  const p1Ms = (room.players.p1.timeMs || 0) + (activeSlot === 'p1' ? liveDeltaMs : 0);
  const p2Ms = (room.players.p2?.timeMs || 0) + (activeSlot === 'p2' ? liveDeltaMs : 0);

  const matchElapsedSec =
    room.status === 'finished'
      ? room.durationSec || 0
      : room.startedAt
      ? Math.max(0, Math.floor((now - room.startedAt) / 1000))
      : 0;

  const isMyTurn = mySlot !== null && activeSlot === mySlot && room.status === 'active';
  const otherSlot: PlayerSlotKey | null =
    mySlot === 'p1' && room.players.p2 ? 'p2' : mySlot === 'p2' ? 'p1' : null;

  const handleTurnClick = async (target: PlayerSlotKey, allowSoloNext = false) => {
    if (busy || room.status === 'finished') return;
    setBusy(true);
    try {
      playTone('turn');
      await onClaimTurn(target, allowSoloNext);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hud-surface p-3 shadow-lg">
      {/* Telemetry Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono-tech inline-flex items-center gap-1 border border-[#F5B731]/40 bg-[#F5B731]/15 px-2 py-0.5 text-[11px] font-bold uppercase text-[#F5B731]">
            <Timer className="h-3.5 w-3.5" />
            {room.turnState.turnNumber > 0
              ? `TURNO ${String(room.turnState.turnNumber).padStart(2, '0')}`
              : 'PRE-DUEL'}
          </span>
          <span className="font-mono-tech inline-flex items-center gap-1 text-[#8B9BB4]">
            <Clock className="h-3.5 w-3.5" />
            {formatSeconds(matchElapsedSec)}
          </span>
        </div>

        <div className="font-mono-tech flex items-center gap-1.5 text-[11px]">
          <span
            className={`border px-2 py-0.5 ${
              activeSlot === 'p1' && room.status === 'active'
                ? 'border-[#10F5B8]/60 bg-[#10F5B8]/15 font-bold text-[#10F5B8]'
                : 'border-[#ECE8E1]/10 bg-[#0A1017] text-[#8B9BB4]'
            }`}
          >
            P1 {formatMsClock(p1Ms)}
          </span>
          {room.players.p2 && (
            <span
              className={`border px-2 py-0.5 ${
                activeSlot === 'p2' && room.status === 'active'
                  ? 'border-[#10F5B8]/60 bg-[#10F5B8]/15 font-bold text-[#10F5B8]'
                  : 'border-[#ECE8E1]/10 bg-[#0A1017] text-[#8B9BB4]'
              }`}
            >
              P2 {formatMsClock(p2Ms)}
            </span>
          )}
        </div>
      </div>

      {/* Main Chess-Clock Turn CTA */}
      {room.status !== 'finished' && mySlot && (
        <div className="mt-2.5 flex flex-col gap-2">
          {!isMyTurn ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTurnClick(mySlot)}
              className="clip-chamfer-sm font-hud flex w-full items-center justify-center gap-2 bg-[#10F5B8] px-4 py-3 text-sm font-bold uppercase tracking-[0.14em] text-[#0A1017] shadow-lg shadow-[#10F5B8]/20 transition active:scale-[0.98] hover:brightness-110 disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              {room.status === 'lobby' ? '¡ES MI TURNO! // INICIAR' : '¡ES MI TURNO!'}
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 border border-[#10F5B8]/50 bg-[#10F5B8]/12 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 animate-pulse bg-[#10F5B8] shadow-[0_0_8px_#10F5B8]" />
                <span className="font-hud text-xs font-bold uppercase tracking-wider text-[#10F5B8]">
                  TU TURNO ACTIVO · RELOJ CORRIENDO
                </span>
              </div>
              {otherSlot ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTurnClick(otherSlot)}
                  className="font-hud inline-flex items-center gap-1 border border-[#10F5B8]/50 bg-[#0A1017] px-2.5 py-1 text-[11px] font-bold uppercase text-[#ECE8E1] hover:border-[#ECE8E1]"
                >
                  <ArrowRightLeft className="h-3 w-3" />
                  PASAR
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTurnClick(mySlot, true)}
                  className="font-hud inline-flex items-center gap-1 border border-[#F5B731]/50 bg-[#0A1017] px-2.5 py-1 text-[11px] font-bold uppercase text-[#F5B731] hover:border-[#F5B731]"
                >
                  <ArrowRightLeft className="h-3 w-3" />
                  SIGUIENTE TURNO (SOLO)
                </button>
              )}
            </div>
          )}

          {/* Phase Selector Pills */}
          {room.status === 'active' && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <span className="font-mono-tech mr-1 text-[10px] font-bold uppercase tracking-widest text-[#8B9BB4]">
                FASE //
              </span>
              {tcgCfg.phases.map((phase) => {
                const active = room.turnState.phase === phase;
                return (
                  <button
                    key={phase}
                    type="button"
                    onClick={() => void onChangePhase(phase)}
                    className={`font-hud px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider transition ${
                      active
                        ? 'bg-[#F5B731] text-[#0A1017]'
                        : 'border border-[#ECE8E1]/10 bg-[#16222E] text-[#8B9BB4] hover:text-[#ECE8E1]'
                    }`}
                  >
                    {phase}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
