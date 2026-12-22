import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { TCG_CATALOG } from '../services/tcg/registry';
import type { GameRoom, PlayerSlotKey } from '../types/tcg';

interface ScoreControlBarProps {
  room: GameRoom;
  mySlot: PlayerSlotKey | null;
  disabled?: boolean;
  onAdjustScore: (slot: PlayerSlotKey, delta: number) => Promise<void>;
}

export function ScoreControlBar({
  room,
  mySlot,
  disabled = false,
  onAdjustScore,
}: ScoreControlBarProps) {
  const tcgCfg = TCG_CATALOG[room.tcg] || TCG_CATALOG.yugioh;
  const [selectedSlot, setSelectedSlot] = useState<PlayerSlotKey>(mySlot || 'p1');
  const [amountStr, setAmountStr] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const p1 = room.players.p1;
  const p2 = room.players.p2;
  const activeSlot: PlayerSlotKey = selectedSlot === 'p2' && !p2 ? 'p1' : selectedSlot;
  const targetPlayer = activeSlot === 'p1' ? p1 : p2;

  const applyDelta = async (sign: 1 | -1) => {
    if (disabled || busy || !targetPlayer) return;
    const num = Number(amountStr);
    if (!Number.isFinite(num) || num <= 0) return;
    setBusy(true);
    try {
      await onAdjustScore(activeSlot, sign * Math.round(num));
      setAmountStr('');
    } finally {
      setBusy(false);
    }
  };

  const fillHalf = () => {
    if (!targetPlayer || targetPlayer.score <= 0) return;
    setAmountStr(String(Math.floor(targetPlayer.score / 2)));
  };

  return (
    <div className="hud-surface p-3 shadow-xl shadow-black/40">
      {/* Dual Esports Scoreboard: P1 Deep Blue vs P2 Cyan (Red/Green reserved strictly for -LP / +LP!) */}
      <div className="grid grid-cols-2 gap-2">
        {/* Player 1 — Deep Royal Blue */}
        <button
          type="button"
          onClick={() => setSelectedSlot('p1')}
          className={`relative flex flex-col border p-2.5 text-left transition ${
            activeSlot === 'p1' && !disabled
              ? 'border-[#3B82F6] bg-[#1D4ED8]/22'
              : 'border-[#ECE8E1]/12 bg-[#111C33]/75 hover:border-[#3B82F6]/60'
          }`}
        >
          {room.turnState.activeSlot === 'p1' && room.status === 'active' && (
            <>
              <span className="pointer-events-none absolute left-0 top-0 h-2.5 w-2.5 border-l-2 border-t-2 border-[#10F5B8]" />
              <span className="pointer-events-none absolute bottom-0 right-0 h-2.5 w-2.5 border-b-2 border-r-2 border-[#10F5B8]" />
            </>
          )}
          <div className="flex items-center justify-between gap-1">
            <span className="font-hud truncate text-[11px] font-bold uppercase tracking-wider text-[#60A5FA]">
              P1 // {p1.displayName}
            </span>
            {room.turnState.activeSlot === 'p1' && room.status === 'active' && (
              <span className="h-2 w-2 shrink-0 animate-pulse bg-[#10F5B8] shadow-[0_0_8px_#10F5B8]" />
            )}
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="font-display text-4xl font-black leading-none tracking-tight text-[#ECE8E1] tabular-nums">
              {p1.score.toLocaleString('es-AR')}
            </span>
            <span className="font-mono-tech text-[10px] font-bold uppercase text-[#60A5FA]">
              {tcgCfg.scoreLabel}
            </span>
          </div>
        </button>

        {/* Player 2 — Pulse Cyan */}
        <button
          type="button"
          disabled={!p2}
          onClick={() => p2 && setSelectedSlot('p2')}
          className={`relative flex flex-col border p-2.5 text-left transition ${
            !p2
              ? 'cursor-default border-dashed border-[#ECE8E1]/15 bg-[#0A1017]/50 opacity-60'
              : activeSlot === 'p2' && !disabled
              ? 'border-[#00D1FF] bg-[#00D1FF]/12'
              : 'border-[#ECE8E1]/12 bg-[#16222E]/70 hover:border-[#00D1FF]/50'
          }`}
        >
          {room.turnState.activeSlot === 'p2' && room.status === 'active' && (
            <>
              <span className="pointer-events-none absolute left-0 top-0 h-2.5 w-2.5 border-l-2 border-t-2 border-[#10F5B8]" />
              <span className="pointer-events-none absolute bottom-0 right-0 h-2.5 w-2.5 border-b-2 border-r-2 border-[#10F5B8]" />
            </>
          )}
          <div className="flex items-center justify-between gap-1">
            <span className="font-hud truncate text-[11px] font-bold uppercase tracking-wider text-[#00D1FF]">
              P2 // {p2 ? p2.displayName : 'ESPERANDO'}
            </span>
            {room.turnState.activeSlot === 'p2' && room.status === 'active' && (
              <span className="h-2 w-2 shrink-0 animate-pulse bg-[#10F5B8] shadow-[0_0_8px_#10F5B8]" />
            )}
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="font-display text-4xl font-black leading-none tracking-tight text-[#ECE8E1] tabular-nums">
              {(p2?.score ?? room.initialScore).toLocaleString('es-AR')}
            </span>
            <span className="font-mono-tech text-[10px] font-bold uppercase text-[#00D1FF]">
              {tcgCfg.scoreLabel}
            </span>
          </div>
        </button>
      </div>

      {/* Always-active +/- Numeric Score Strip */}
      {!disabled && targetPlayer && (
        <div className="mt-2.5 space-y-2 border-t border-[#ECE8E1]/10 pt-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy || !amountStr || Number(amountStr) <= 0}
              onClick={() => void applyDelta(-1)}
              className="clip-chamfer-sm flex h-11 w-12 shrink-0 items-center justify-center bg-[#FF4655] text-[#ECE8E1] shadow-md shadow-[#FF4655]/25 transition active:scale-95 hover:bg-[#ff5b68] disabled:opacity-35"
              title={`Restar ${tcgCfg.scoreLabel} a ${targetPlayer.displayName}`}
            >
              <Minus className="h-5 w-5 stroke-[2.75]" />
            </button>

            <div className="relative flex-1">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                placeholder={`CANT. ${tcgCfg.scoreLabel} (${targetPlayer.displayName.split(' ')[0].toUpperCase()})`}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="font-mono-tech h-11 w-full border border-[#ECE8E1]/15 bg-[#0A1017] px-3 text-center text-base font-bold text-[#ECE8E1] outline-none placeholder:text-[11px] placeholder:font-normal placeholder:tracking-wider placeholder:text-[#8B9BB4]/60 focus:border-[#F5B731]"
              />
            </div>

            <button
              type="button"
              disabled={busy || !amountStr || Number(amountStr) <= 0}
              onClick={() => void applyDelta(1)}
              className="clip-chamfer-sm flex h-11 w-12 shrink-0 items-center justify-center bg-[#10F5B8] text-[#0A1017] shadow-md shadow-[#10F5B8]/25 transition active:scale-95 hover:brightness-110 disabled:opacity-35"
              title={`Sumar ${tcgCfg.scoreLabel} a ${targetPlayer.displayName}`}
            >
              <Plus className="h-5 w-5 stroke-[2.75]" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="flex flex-wrap gap-1">
              {tcgCfg.scorePresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmountStr(String(preset))}
                  className="font-mono-tech border border-[#ECE8E1]/12 bg-[#16222E] px-2 py-1 text-[11px] font-bold text-[#ECE8E1] transition hover:border-[#F5B731] hover:text-[#F5B731] active:scale-95"
                >
                  {preset}
                </button>
              ))}
              <button
                type="button"
                onClick={fillHalf}
                className="font-mono-tech border border-[#F5B731]/40 bg-[#F5B731]/10 px-2 py-1 text-[11px] font-bold text-[#F5B731] transition hover:bg-[#F5B731]/20 active:scale-95"
              >
                ½
              </button>
            </div>
            <span className="font-mono-tech text-[10px] uppercase text-[#8B9BB4]">
              TARGET //{' '}
              <strong className={activeSlot === 'p1' ? 'text-[#60A5FA]' : 'text-[#00D1FF]'}>
                {targetPlayer.displayName.split(' ')[0]}
              </strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
