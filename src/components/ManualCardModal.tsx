import { useEffect, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { getTcgProvider } from '../services/tcg/registry';
import type { CardData, TcgId } from '../types/tcg';

interface ManualCardModalProps {
  tcg: TcgId;
  title?: string;
  subtitle?: string;
  onSelect: (card: CardData) => Promise<void> | void;
  onClose: () => void;
}

export function ManualCardModal({
  tcg,
  title = 'CARGAR CARTA MANUAL',
  subtitle = 'Buscá por nombre en inglés o español, o por código de 8 dígitos (YGOPRODeck).',
  onSelect,
  onClose,
}: ManualCardModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CardData[]>([]);
  const [loading, setLoading] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearched(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const provider = getTcgProvider(tcg);
        const found = await provider.searchCards(trimmed);
        if (!cancelled) {
          setResults(found);
          setSearched(true);
        }
      } catch {
        if (!cancelled) {
          setResults([]);
          setSearched(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, tcg]);

  const handlePick = async (card: CardData) => {
    setSubmittingId(card.passcode);
    try {
      await onSelect(card);
      onClose();
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0A1017]/85 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="clip-chamfer hud-surface flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#ECE8E1]/12 px-5 py-4">
          <div>
            <div className="font-mono-tech text-[9px] uppercase tracking-[0.2em] text-[#00D1FF]">
              CARD DATABASE // YGOPRODECK
            </div>
            <h3 className="font-display text-2xl font-black uppercase leading-none text-[#ECE8E1]">
              {title}
            </h3>
            <p className="mt-1 text-xs text-[#8B9BB4]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#ECE8E1]/15 p-1.5 text-[#8B9BB4] hover:border-[#FF4655] hover:text-[#ECE8E1]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-[#ECE8E1]/12 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B9BB4]" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ej: Dark Magician, Mago Oscuro, Ash Blossom, 46986414..."
              className="w-full border border-[#ECE8E1]/15 bg-[#0A1017] py-2.5 pl-10 pr-10 text-sm text-[#ECE8E1] outline-none focus:border-[#00D1FF]"
            />
            {loading && (
              <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#00D1FF]" />
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8B9BB4]">
              {searched
                ? 'Sin coincidencias. Probá con otro término en inglés o español.'
                : 'Escribí al menos 2 letras o el código de 8 dígitos.'}
            </div>
          ) : (
            <div className="space-y-2">
              {results.map((card) => (
                <button
                  key={card.passcode}
                  type="button"
                  disabled={submittingId !== null}
                  onClick={() => void handlePick(card)}
                  className="hud-panel flex w-full items-center gap-3 p-2.5 text-left transition hover:border-[#00D1FF] disabled:opacity-50"
                >
                  {card.imageSmallUrl ? (
                    <img
                      src={card.imageSmallUrl}
                      alt={card.nameEn}
                      className="h-16 w-11 shrink-0 object-cover shadow"
                    />
                  ) : (
                    <div className="h-16 w-11 shrink-0 bg-[#0A1017]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-hud truncate text-sm font-bold uppercase text-[#ECE8E1]">
                      {card.nameEs}
                    </div>
                    {card.nameEs !== card.nameEn && (
                      <div className="truncate text-xs text-[#8B9BB4]">{card.nameEn}</div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8B9BB4]">
                      <span className="bg-[#F5B731]/15 px-1.5 py-0.5 font-mono-tech text-[10px] text-[#F5B731]">
                        {card.type}
                      </span>
                      {card.atk != null && (
                        <span className="font-mono-tech text-[10px] text-[#ECE8E1]">
                          ATK {card.atk} / DEF {card.def ?? '?'}
                        </span>
                      )}
                    </div>
                  </div>
                  {submittingId === card.passcode && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#00D1FF]" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
