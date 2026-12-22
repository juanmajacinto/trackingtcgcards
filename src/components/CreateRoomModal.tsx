import { useState } from 'react';
import { Check, Crosshair, Lock, Users, X } from 'lucide-react';
import { TCG_CATALOG, TCG_LIST } from '../services/tcg/registry';
import type { FriendRecord, TcgId } from '../types/tcg';

interface CreateRoomModalProps {
  friends: FriendRecord[];
  onCreate: (config: {
    name: string;
    tcg: TcgId;
    initialScore: number;
    invitedFriendUids: string[];
  }) => Promise<void>;
  onClose: () => void;
}

export function CreateRoomModal({ friends, onCreate, onClose }: CreateRoomModalProps) {
  const [name, setName] = useState('Duelo en casa');
  const [tcg, setTcg] = useState<TcgId>('yugioh');
  const [initialScore, setInitialScore] = useState<string>(
    String(TCG_CATALOG.yugioh.defaultInitialScore)
  );
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedConfig = TCG_CATALOG[tcg];

  const toggleFriend = (uid: string) => {
    setSelectedFriends((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSelectTcg = (id: TcgId) => {
    const cfg = TCG_CATALOG[id];
    if (!cfg.available) return;
    setTcg(id);
    setInitialScore(String(cfg.defaultInitialScore));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericScore = Number(initialScore);
    if (!Number.isFinite(numericScore) || numericScore < 1) {
      setError('Ingresá un puntaje inicial válido mayor a 0.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        name: name.trim() || 'Duelo TCG',
        tcg,
        initialScore: Math.round(numericScore),
        invitedFriendUids: selectedFriends,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear la sala.');
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0A1017]/85 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="clip-chamfer hud-surface max-h-[92vh] w-full max-w-lg overflow-y-auto shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#ECE8E1]/12 bg-[#0F1923]/95 px-5 py-4 backdrop-blur">
          <div className="flex items-center gap-2">
            <Crosshair className="h-5 w-5 text-[#FF4655]" />
            <div>
              <div className="font-mono-tech text-[9px] uppercase tracking-[0.2em] text-[#FF4655]">
                MATCH CONFIG
              </div>
              <h3 className="font-display text-2xl font-black uppercase leading-none text-[#ECE8E1]">
                CREAR NUEVA SALA
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#ECE8E1]/15 p-1.5 text-[#8B9BB4] hover:border-[#FF4655] hover:text-[#ECE8E1]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          {/* Room Name */}
          <div>
            <label className="font-mono-tech mb-1.5 block text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
              NOMBRE DE LA SALA
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={48}
              placeholder="Ej: Duelo del viernes, Revancha..."
              className="w-full border border-[#ECE8E1]/15 bg-[#0A1017] px-3.5 py-2.5 text-sm text-[#ECE8E1] outline-none focus:border-[#FF4655]"
            />
          </div>

          {/* Multi-TCG Selector */}
          <div>
            <label className="font-mono-tech mb-1.5 block text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
              UNIVERSO TCG
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {TCG_LIST.map((item) => {
                const active = tcg === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!item.available}
                    onClick={() => handleSelectTcg(item.id)}
                    className={`clip-chamfer-sm relative flex flex-col items-start border p-3 text-left transition ${
                      active
                        ? 'border-[#FF4655] bg-[#FF4655]/15'
                        : item.available
                        ? 'border-[#ECE8E1]/14 bg-[#16222E]/70 hover:border-[#ECE8E1]/35'
                        : 'cursor-not-allowed border-[#ECE8E1]/10 bg-[#0A1017]/60 opacity-45'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="font-hud text-sm font-bold uppercase text-[#ECE8E1]">
                        {item.name}
                      </span>
                      {item.available ? (
                        <span className="bg-[#10F5B8]/20 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold uppercase text-[#10F5B8]">
                          LIVE
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 bg-[#16222E] px-1.5 py-0.5 font-mono-tech text-[9px] text-[#8B9BB4]">
                          <Lock className="h-2.5 w-2.5" />
                          PRONTO
                        </span>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#8B9BB4]">
                      {item.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Initial Score / LP */}
          <div>
            <label className="font-mono-tech mb-1.5 block text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
              PUNTOS INICIALES ({selectedConfig.scoreLabel})
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={999999}
                value={initialScore}
                onChange={(e) => setInitialScore(e.target.value)}
                className="font-display w-36 border border-[#ECE8E1]/15 bg-[#0A1017] px-3.5 py-2 text-2xl font-black text-[#F5B731] outline-none focus:border-[#F5B731]"
              />
              {tcg === 'yugioh' && (
                <div className="flex flex-wrap gap-1.5">
                  {[4000, 8000, 16000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setInitialScore(String(val))}
                      className={`font-mono-tech border px-2.5 py-2 text-xs font-bold transition ${
                        Number(initialScore) === val
                          ? 'border-[#F5B731] bg-[#F5B731]/20 text-[#F5B731]'
                          : 'border-[#ECE8E1]/15 bg-[#16222E] text-[#8B9BB4] hover:text-[#ECE8E1]'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Invite Registered Friends */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="font-mono-tech inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
                <Users className="h-3.5 w-3.5 text-[#00D1FF]" />
                INVITAR AMIGO (OPCIONAL)
              </label>
              <span className="text-[11px] text-[#8B9BB4]">+ QR / Código al crear</span>
            </div>

            {friends.length === 0 ? (
              <div className="border border-dashed border-[#ECE8E1]/15 bg-[#0A1017]/50 p-3 text-xs text-[#8B9BB4]">
                Sin amigos agregados aún. Al crear la sala tendrás QR y código directo para invitar al Jugador 2.
              </div>
            ) : (
              <div className="max-h-40 space-y-1.5 overflow-y-auto border border-[#ECE8E1]/12 bg-[#0A1017]/70 p-2">
                {friends.map((f) => {
                  const checked = selectedFriends.includes(f.uid);
                  return (
                    <button
                      key={f.uid}
                      type="button"
                      onClick={() => toggleFriend(f.uid)}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left transition ${
                        checked
                          ? 'border border-[#00D1FF]/60 bg-[#00D1FF]/15 text-[#ECE8E1]'
                          : 'border border-transparent text-[#8B9BB4] hover:bg-[#16222E]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {f.photoURL ? (
                          <img
                            src={f.photoURL}
                            alt={f.displayName}
                            className="h-7 w-7 object-cover"
                          />
                        ) : (
                          <div className="flex h-7 w-7 items-center justify-center bg-[#16222E] text-xs font-bold">
                            {f.displayName[0]?.toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-hud truncate text-sm font-bold uppercase text-[#ECE8E1]">
                            {f.displayName}
                          </div>
                          <div className="truncate text-[11px] text-[#8B9BB4]">{f.email}</div>
                        </div>
                      </div>
                      <div
                        className={`flex h-5 w-5 shrink-0 items-center justify-center border ${
                          checked
                            ? 'border-[#00D1FF] bg-[#00D1FF] text-[#0A1017]'
                            : 'border-[#ECE8E1]/25'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="border-l-2 border-[#FF4655] bg-[#FF4655]/15 px-3 py-2 text-xs text-[#ECE8E1]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="font-hud border border-[#ECE8E1]/15 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-[#8B9BB4] hover:text-[#ECE8E1]"
            >
              CANCELAR
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="clip-chamfer-sm font-hud bg-[#FF4655] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#ECE8E1] shadow-lg shadow-[#FF4655]/25 transition hover:bg-[#ff5b68] disabled:opacity-50"
            >
              {submitting ? 'CREANDO...' : 'DESPLEGAR SALA'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
