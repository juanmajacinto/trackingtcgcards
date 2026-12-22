import { Award, Clock, ExternalLink, Flame, Sparkles, Swords, TrendingUp, Zap } from 'lucide-react';
import { formatSeconds } from '../lib/format';
import type { UserGameSummary, UserStats } from '../types/tcg';

interface StatsPanelProps {
  stats: UserStats | null;
  finishedGames: UserGameSummary[];
  myUid: string;
}

export function StatsPanel({ stats, finishedGames, myUid }: StatsPanelProps) {
  // Fallback calculation from finishedGames if userStats hasn't accumulated yet
  const totalGames = stats?.totalGames ?? finishedGames.length;
  const wins =
    stats?.wins ??
    finishedGames.filter((g) => {
      if (g.myResult) return g.myResult === 'win';
      return (g.winner === 'p1' && g.p1Uid === myUid) || (g.winner === 'p2' && g.p2Uid === myUid);
    }).length;
  const losses =
    stats?.losses ??
    finishedGames.filter((g) => g.myResult === 'loss').length;
  const draws =
    stats?.draws ??
    finishedGames.filter((g) => g.winner === 'draw' || g.myResult === 'draw').length;

  const decided = wins + losses;
  const winRate = decided > 0 ? Math.round((wins / decided) * 100) : 0;

  const avgWinSec =
    wins > 0 && (stats?.winDurationSecSum || 0) > 0
      ? Math.round((stats!.winDurationSecSum || 0) / wins)
      : 0;
  const totalDurationSec =
    stats?.totalDurationSec ??
    finishedGames.reduce((acc, g) => acc + (g.durationSec || 0), 0);
  const avgTurns =
    totalGames > 0 && (stats?.totalTurns || 0) > 0
      ? ((stats!.totalTurns || 0) / totalGames).toFixed(1)
      : '—';
  const totalCardsPlayed =
    stats?.totalCardsPlayed ??
    finishedGames.reduce((acc, g) => acc + (g.cardCount || 0), 0);
  const biggestHit = stats?.biggestHit ?? 0;
  const bestStreak = stats?.bestStreak ?? 0;
  const currentStreak = stats?.currentStreak ?? 0;

  const topCards = Object.values(stats?.cardUsage || {})
    .sort((a, b) => b.count - a.count || b.lastPlayedAt - a.lastPlayedAt)
    .slice(0, 5);
  const mvpCard = topCards[0] || null;
  const maxCardCount = mvpCard?.count || 1;

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="hud-surface border-l-2 border-l-[#F5B731] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-mono-tech text-[10px] font-bold uppercase tracking-[0.22em] text-[#F5B731]">
              ARENA ANALYTICS // PLAYER PROFILE
            </div>
            <h2 className="font-display text-3xl font-black uppercase leading-tight text-[#ECE8E1]">
              ESTADÍSTICAS DEL DUELISTA
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 border border-[#F5B731]/50 bg-[#F5B731]/15 px-2.5 py-1 font-mono-tech text-[10px] font-bold uppercase text-[#F5B731]">
            <Sparkles className="h-3 w-3" />
            PRO PREVIEW
          </span>
        </div>

        {/* Win Rate Visual Bar */}
        <div className="mt-4">
          <div className="flex items-end justify-between">
            <div>
              <span className="font-display text-5xl font-black leading-none text-[#10F5B8] tabular-nums">
                {winRate}%
              </span>
              <span className="font-mono-tech ml-2 text-[10px] uppercase tracking-widest text-[#8B9BB4]">
                WIN RATE
              </span>
            </div>
            <div className="font-mono-tech flex gap-3 text-xs">
              <span className="text-[#10F5B8] font-bold">{wins}W</span>
              <span className="text-[#FF4655] font-bold">{losses}L</span>
              <span className="text-[#F5B731] font-bold">{draws}D</span>
            </div>
          </div>

          <div className="mt-2 flex h-2 w-full overflow-hidden bg-[#0A1017]">
            <div
              className="bg-[#10F5B8] transition-all"
              style={{ width: `${decided > 0 ? (wins / decided) * 100 : 0}%` }}
            />
            <div
              className="bg-[#FF4655] transition-all"
              style={{ width: `${decided > 0 ? (losses / decided) * 100 : 0}%` }}
            />
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="hud-surface p-3.5">
          <div className="font-mono-tech flex items-center gap-1.5 text-[10px] uppercase text-[#8B9BB4]">
            <Clock className="h-3.5 w-3.5 text-[#10F5B8]" />
            PROM. VICTORIA
          </div>
          <div className="font-display mt-1 text-3xl font-black text-[#ECE8E1]">
            {avgWinSec > 0 ? formatSeconds(avgWinSec) : '—'}
          </div>
          <div className="text-[11px] text-[#8B9BB4]">Tiempo medio al ganar</div>
        </div>

        <div className="hud-surface p-3.5">
          <div className="font-mono-tech flex items-center gap-1.5 text-[10px] uppercase text-[#8B9BB4]">
            <Flame className="h-3.5 w-3.5 text-[#FF4655]" />
            RACHA / RÉCORD
          </div>
          <div className="font-display mt-1 text-3xl font-black text-[#ECE8E1]">
            {currentStreak}{' '}
            <span className="text-lg text-[#F5B731]">/ MAX {bestStreak}</span>
          </div>
          <div className="text-[11px] text-[#8B9BB4]">Victorias consecutivas</div>
        </div>

        <div className="hud-surface p-3.5">
          <div className="font-mono-tech flex items-center gap-1.5 text-[10px] uppercase text-[#8B9BB4]">
            <Zap className="h-3.5 w-3.5 text-[#F5B731]" />
            MAYOR GOLPE LP
          </div>
          <div className="font-display mt-1 text-3xl font-black text-[#FF4655]">
            {biggestHit > 0 ? `-${biggestHit.toLocaleString('es-AR')}` : '—'}
          </div>
          <div className="text-[11px] text-[#8B9BB4]">Daño en un impacto</div>
        </div>

        <div className="hud-surface p-3.5">
          <div className="font-mono-tech flex items-center gap-1.5 text-[10px] uppercase text-[#8B9BB4]">
            <Swords className="h-3.5 w-3.5 text-[#00D1FF]" />
            DUELOS / TURNOS
          </div>
          <div className="font-display mt-1 text-3xl font-black text-[#ECE8E1]">
            {totalGames}{' '}
            <span className="text-lg text-[#8B9BB4]">({avgTurns} T)</span>
          </div>
          <div className="text-[11px] text-[#8B9BB4]">Partidas y turnos prom.</div>
        </div>

        <div className="hud-surface p-3.5">
          <div className="font-mono-tech flex items-center gap-1.5 text-[10px] uppercase text-[#8B9BB4]">
            <TrendingUp className="h-3.5 w-3.5 text-[#10F5B8]" />
            CARTAS JUGADAS
          </div>
          <div className="font-display mt-1 text-3xl font-black text-[#ECE8E1]">
            {totalCardsPlayed}
          </div>
          <div className="text-[11px] text-[#8B9BB4]">Escaneadas y manuales</div>
        </div>

        <div className="hud-surface p-3.5">
          <div className="font-mono-tech flex items-center gap-1.5 text-[10px] uppercase text-[#8B9BB4]">
            <Clock className="h-3.5 w-3.5 text-[#F5B731]" />
            TIEMPO EN ARENA
          </div>
          <div className="font-display mt-1 text-3xl font-black text-[#ECE8E1]">
            {totalDurationSec > 0 ? formatSeconds(totalDurationSec) : '00:00'}
          </div>
          <div className="text-[11px] text-[#8B9BB4]">Total acumulado</div>
        </div>
      </div>

      {/* MVP Most Used Card Showcase */}
      <div className="clip-chamfer hud-surface border border-[#F5B731]/40 p-4">
        <div className="font-mono-tech flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-[#F5B731]">
          <Award className="h-4 w-4" />
          CARTA INSIGNIA // MÁS UTILIZADA
        </div>

        {!mvpCard ? (
          <div className="mt-3 border border-dashed border-[#ECE8E1]/15 bg-[#0A1017]/60 p-5 text-center text-xs text-[#8B9BB4]">
            Jugá y finalizá tu primera partida (incluso en modo 1 jugador + Asistente) para desbloquear tu Carta Insignia y el Top 5.
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-4 sm:flex-row">
            {mvpCard.imageUrl && (
              <div className="relative mx-auto w-36 shrink-0 sm:mx-0">
                <span className="pointer-events-none absolute -left-1 -top-1 h-4 w-4 border-l-2 border-t-2 border-[#F5B731]" />
                <span className="pointer-events-none absolute -bottom-1 -right-1 h-4 w-4 border-b-2 border-r-2 border-[#FF4655]" />
                <img
                  src={mvpCard.imageUrl}
                  alt={mvpCard.nameEn}
                  className="w-full border border-[#ECE8E1]/20 shadow-2xl"
                />
              </div>
            )}
            <div className="flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="bg-[#F5B731] px-2 py-0.5 font-mono-tech text-[11px] font-black uppercase text-[#0A1017]">
                  {mvpCard.count}x JUGADA
                </span>
                <span className="bg-[#16222E] px-2 py-0.5 font-mono-tech text-[10px] uppercase text-[#00D1FF]">
                  {mvpCard.type}
                </span>
              </div>
              <h3 className="font-display text-3xl font-black uppercase leading-none text-[#ECE8E1]">
                {mvpCard.nameEs}
              </h3>
              {mvpCard.nameEs !== mvpCard.nameEn && (
                <div className="text-xs text-[#8B9BB4]">{mvpCard.nameEn}</div>
              )}
              {mvpCard.atk != null && (
                <div className="font-mono-tech text-xs font-bold text-[#FF4655]">
                  ATK {mvpCard.atk} / DEF {mvpCard.def ?? '?'}
                </div>
              )}
              <a
                href={mvpCard.officialUrl}
                target="_blank"
                rel="noreferrer"
                className="font-hud mt-2 inline-flex items-center gap-1.5 border border-[#00D1FF]/45 bg-[#00D1FF]/10 px-3 py-1.5 text-xs font-bold uppercase text-[#00D1FF] hover:bg-[#00D1FF]/20"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                VER EN YGOPRODECK
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Top 5 Cards Bar Chart */}
      {topCards.length > 1 && (
        <div className="hud-surface p-4">
          <div className="font-mono-tech mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B9BB4]">
            TOP 5 CARTAS DE TU DECK
          </div>
          <div className="space-y-2.5">
            {topCards.map((c, i) => (
              <div key={c.passcode} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-hud truncate font-bold uppercase text-[#ECE8E1]">
                    <span className="font-mono-tech mr-1.5 text-[#F5B731]">
                      0{i + 1}
                    </span>
                    {c.nameEs}
                  </span>
                  <span className="font-mono-tech shrink-0 text-[11px] font-bold text-[#10F5B8]">
                    {c.count}x
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#0A1017]">
                  <div
                    className="h-full bg-gradient-to-r from-[#FF4655] to-[#F5B731]"
                    style={{ width: `${Math.max(8, (c.count / maxCardCount) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
