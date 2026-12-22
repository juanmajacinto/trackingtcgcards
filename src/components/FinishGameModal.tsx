import { useState } from 'react';
import { Flag, Trophy, X } from 'lucide-react';
import type { GameRoom, PlayerSlotKey } from '../types/tcg';

interface FinishGameModalProps {
  room: GameRoom;
  roleLabel: 'Host' | 'Asistente';
  onConfirm: (winner: PlayerSlotKey | 'draw' | null, reason: string) => Promise<void>;
  onClose: () => void;
}

export function FinishGameModal({
  room,
  roleLabel,
  onConfirm,
  onClose,
}: FinishGameModalProps) {
  const defaultWinner: PlayerSlotKey | 'draw' | null =
    room.players.p2 && room.players.p1.score !== room.players.p2.score
      ? room.players.p1.score > room.players.p2.score
        ? 'p1'
        : 'p2'
      : null;

  const [winner, setWinner] = useState<PlayerSlotKey | 'draw' | null>(defaultWinner);
  const [reason, setReason] = useState('LP a 0 / Victoria');
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm(winner, reason);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1017]/85 p-4 backdrop-blur-sm">
      <div className="clip-chamfer hud-surface w-full max-w-md border-t-2 border-t-[#FF4655] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-[#FF4655]" />
            <h3 className="font-display text-2xl font-black uppercase text-[#ECE8E1]">
              FINALIZAR SALA
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#ECE8E1]/15 p-1 text-[#8B9BB4] hover:border-[#FF4655] hover:text-[#ECE8E1]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-xs text-[#8B9BB4]">
          Al cerrar como <strong className="text-[#ECE8E1]">{roleLabel}</strong>, se detienen los relojes y el escáner y se guarda el log completo en el historial de ambos jugadores.
        </p>

        <div className="mt-4">
          <label className="font-mono-tech mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-[#F5B731]">
            <Trophy className="h-3.5 w-3.5" />
            RESULTADO DEL DUELO
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setWinner('p1')}
              className={`font-hud border px-3 py-2 text-xs font-bold uppercase transition ${
                winner === 'p1'
                  ? 'border-[#FF4655] bg-[#FF4655]/20 text-[#ECE8E1]'
                  : 'border-[#ECE8E1]/15 bg-[#16222E] text-[#8B9BB4]'
              }`}
            >
              GANÓ {room.players.p1.displayName.split(' ')[0]}
            </button>
            {room.players.p2 && (
              <button
                type="button"
                onClick={() => setWinner('p2')}
                className={`font-hud border px-3 py-2 text-xs font-bold uppercase transition ${
                  winner === 'p2'
                    ? 'border-[#00D1FF] bg-[#00D1FF]/20 text-[#ECE8E1]'
                    : 'border-[#ECE8E1]/15 bg-[#16222E] text-[#8B9BB4]'
                }`}
              >
                GANÓ {room.players.p2.displayName.split(' ')[0]}
              </button>
            )}
            <button
              type="button"
              onClick={() => setWinner('draw')}
              className={`font-hud border px-3 py-2 text-xs font-bold uppercase transition ${
                winner === 'draw'
                  ? 'border-[#F5B731] bg-[#F5B731]/20 text-[#F5B731]'
                  : 'border-[#ECE8E1]/15 bg-[#16222E] text-[#8B9BB4]'
              }`}
            >
              EMPATE
            </button>
            <button
              type="button"
              onClick={() => setWinner(null)}
              className={`font-hud border px-3 py-2 text-xs font-bold uppercase transition ${
                winner === null
                  ? 'border-[#ECE8E1]/60 bg-[#16222E] text-[#ECE8E1]'
                  : 'border-[#ECE8E1]/15 bg-[#0A1017] text-[#8B9BB4]'
              }`}
            >
              SIN DEFINIR
            </button>
          </div>
        </div>

        <div className="mt-4">
          <label className="font-mono-tech mb-1.5 block text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
            MOTIVO
          </label>
          <div className="flex flex-wrap gap-1.5">
            {['LP a 0 / Victoria', 'Rendición', 'Efecto especial', 'Cierre amistoso'].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={`border px-2.5 py-1 text-xs transition ${
                  reason === r
                    ? 'border-[#F5B731] bg-[#F5B731]/20 text-[#F5B731]'
                    : 'border-[#ECE8E1]/15 bg-[#16222E] text-[#8B9BB4]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="font-hud border border-[#ECE8E1]/15 px-4 py-2 text-xs font-bold uppercase text-[#8B9BB4] hover:text-[#ECE8E1]"
          >
            CANCELAR
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className="clip-chamfer-sm font-hud bg-[#FF4655] px-5 py-2 text-xs font-bold uppercase tracking-wider text-[#ECE8E1] hover:bg-[#ff5b68] disabled:opacity-50"
          >
            {busy ? 'CERRANDO...' : 'CONFIRMAR CIERRE'}
          </button>
        </div>
      </div>
    </div>
  );
}
