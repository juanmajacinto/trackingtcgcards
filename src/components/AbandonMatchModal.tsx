import { AlertTriangle, LogOut, Minimize2, X } from 'lucide-react';

interface AbandonMatchModalProps {
  roomName: string;
  isSolo: boolean;
  onMinimize: () => void;
  onSurrender: () => Promise<void>;
  onClose: () => void;
}

export function AbandonMatchModal({
  roomName,
  isSolo,
  onMinimize,
  onSurrender,
  onClose,
}: AbandonMatchModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1017]/90 p-4 backdrop-blur-sm">
      <div className="clip-chamfer hud-surface w-full max-w-md border-t-2 border-t-[#FF4655] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0 text-[#FF4655]" />
            <div>
              <div className="font-mono-tech text-[9px] uppercase tracking-[0.2em] text-[#FF4655]">
                WARNING // ACTIVE MATCH
              </div>
              <h3 className="font-display text-2xl font-black uppercase leading-none text-[#ECE8E1]">
                ¿SALIR DE LA PARTIDA?
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#ECE8E1]/15 p-1 text-[#8B9BB4] hover:border-[#ECE8E1] hover:text-[#ECE8E1]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#8B9BB4]">
          La sala <strong className="text-[#ECE8E1]">&quot;{roomName}&quot;</strong> está activa. Podés{' '}
          <strong className="text-[#00D1FF]">minimizar al menú</strong> sin perder datos (la sala y el escáner siguen activos en tiempo real), o{' '}
          <strong className="text-[#FF4655]">abandonar y rendirte</strong>
          {isSolo
            ? ' cerrando la sesión de prueba.'
            : ' — en ese caso se te dará por perdida la partida automáticamente.'}
        </p>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={onMinimize}
            className="clip-chamfer-sm font-hud flex w-full items-center justify-center gap-2 border border-[#00D1FF]/55 bg-[#00D1FF]/15 px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#00D1FF] transition hover:bg-[#00D1FF]/25"
          >
            <Minimize2 className="h-4 w-4" />
            VOLVER AL MENÚ (SALA SIGUE ABIERTA)
          </button>

          <button
            type="button"
            onClick={() => void onSurrender()}
            className="clip-chamfer-sm font-hud flex w-full items-center justify-center gap-2 bg-[#FF4655] px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#ECE8E1] shadow-lg shadow-[#FF4655]/25 transition hover:bg-[#ff5b68]"
          >
            <LogOut className="h-4 w-4" />
            {isSolo
              ? 'FINALIZAR PRÁCTICA SOLO'
              : 'ABANDONAR Y RENDIRSE (DERROTA)'}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="font-hud w-full border border-[#ECE8E1]/15 py-2.5 text-xs font-bold uppercase tracking-wider text-[#8B9BB4] hover:text-[#ECE8E1]"
          >
            SEGUIR JUGANDO
          </button>
        </div>
      </div>
    </div>
  );
}
