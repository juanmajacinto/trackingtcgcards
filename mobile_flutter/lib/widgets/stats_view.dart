import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import '../models/tcg_models.dart';
import '../services/device_service.dart';
import '../theme/tactical_theme.dart';
import '../widgets/tactical_widgets.dart';

class FlutterStatsView extends StatelessWidget {
  const FlutterStatsView({
    super.key,
    required this.stats,
    required this.finishedGames,
    required this.myUid,
  });

  final UserStats? stats;
  final List<UserGameSummary> finishedGames;
  final String myUid;

  @override
  Widget build(BuildContext context) {
    final totalGames = stats?.totalGames ?? finishedGames.length;
    final wins = stats?.wins ??
        finishedGames.where((g) => g.myResult == 'win').length;
    final losses = stats?.losses ??
        finishedGames.where((g) => g.myResult == 'loss').length;
    final draws = stats?.draws ??
        finishedGames.where((g) => g.myResult == 'draw' || g.winner == 'draw').length;

    final decided = wins + losses;
    final winRate = decided > 0 ? ((wins / decided) * 100).round() : 0;
    final avgWinSec = (wins > 0 && (stats?.winDurationSecSum ?? 0) > 0)
        ? (stats!.winDurationSecSum / wins).round()
        : 0;
    final totalDurationSec = stats?.totalDurationSec ??
        finishedGames.fold<int>(0, (acc, g) => acc + (g.durationSec ?? 0));
    final totalCards = stats?.totalCardsPlayed ??
        finishedGames.fold<int>(0, (acc, g) => acc + g.cardCount);
    final biggestHit = stats?.biggestHit ?? 0;
    final streak = stats?.currentStreak ?? 0;
    final bestStreak = stats?.bestStreak ?? 0;

    final topCards = (stats?.cardUsage.values.toList() ?? <CardUsageStat>[])
      ..sort((a, b) {
        final c = b.count.compareTo(a.count);
        return c != 0 ? c : b.lastPlayedAt.compareTo(a.lastPlayedAt);
      });
    final top5 = topCards.take(5).toList();
    final mvp = top5.isNotEmpty ? top5.first : null;
    final maxCount = mvp?.count ?? 1;

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.all(14),
      children: [
        TacticalSurface(
          leftAccentColor: TacticalColors.gold,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'ARENA ANALYTICS',
                    style: TacticalTypography.mono(
                      size: 10,
                      color: TacticalColors.gold,
                    ),
                  ),
                  const HudTag(label: 'PRO PREVIEW', color: TacticalColors.gold),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'ESTADÍSTICAS DEL DUELISTA',
                style: TacticalTypography.display(size: 28),
              ),
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(
                        '$winRate%',
                        style: TacticalTypography.display(
                          size: 46,
                          color: TacticalColors.mint,
                          height: 1,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text('WIN RATE', style: TacticalTypography.mono(size: 10)),
                    ],
                  ),
                  Row(
                    children: [
                      Text('${wins}W',
                          style: TacticalTypography.mono(
                              size: 12, color: TacticalColors.mint)),
                      const SizedBox(width: 10),
                      Text('${losses}L',
                          style: TacticalTypography.mono(
                              size: 12, color: TacticalColors.crimson)),
                      const SizedBox(width: 10),
                      Text('${draws}D',
                          style: TacticalTypography.mono(
                              size: 12, color: TacticalColors.gold)),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SizedBox(
                height: 7,
                child: Row(
                  children: [
                    if (decided > 0 && wins > 0)
                      Expanded(
                        flex: wins,
                        child: Container(color: TacticalColors.mint),
                      ),
                    if (decided > 0 && losses > 0)
                      Expanded(
                        flex: losses,
                        child: Container(color: TacticalColors.crimson),
                      ),
                    if (decided == 0)
                      Expanded(
                        child: Container(color: TacticalColors.panel),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisSpacing: 8,
          mainAxisSpacing: 8,
          childAspectRatio: 1.55,
          children: [
            _KpiTile(
              icon: LucideIcons.clock,
              color: TacticalColors.mint,
              label: 'PROM. VICTORIA',
              value: avgWinSec > 0 ? formatSeconds(avgWinSec) : '—',
            ),
            _KpiTile(
              icon: LucideIcons.flame,
              color: TacticalColors.crimson,
              label: 'RACHA / MAX',
              value: '$streak / $bestStreak',
            ),
            _KpiTile(
              icon: LucideIcons.zap,
              color: TacticalColors.gold,
              label: 'MAYOR GOLPE LP',
              value: biggestHit > 0 ? '-$biggestHit' : '—',
            ),
            _KpiTile(
              icon: LucideIcons.swords,
              color: TacticalColors.cyan,
              label: 'DUELOS / CARTAS',
              value: '$totalGames / $totalCards',
            ),
          ],
        ),
        const SizedBox(height: 10),
        TacticalSurface(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('TIEMPO TOTAL EN ARENA', style: TacticalTypography.mono(size: 10)),
              Text(
                formatSeconds(totalDurationSec),
                style: TacticalTypography.display(size: 24, color: TacticalColors.gold),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // MVP Card Showcase
        TacticalSurface(
          chamfer: true,
          borderColor: TacticalColors.gold.withValues(alpha: 0.45),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(LucideIcons.award, color: TacticalColors.gold, size: 16),
                  const SizedBox(width: 6),
                  Text(
                    'CARTA INSIGNIA // MÁS UTILIZADA',
                    style: TacticalTypography.mono(
                      size: 10,
                      color: TacticalColors.gold,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (mvp == null)
                Text(
                  'Jugá y finalizá tu primera partida (incluso en modo 1 player + Asistente) para ver tu Carta Insignia con portada HD.',
                  style: TacticalTypography.body(size: 12, color: TacticalColors.steel),
                )
              else
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (mvp.imageUrl.isNotEmpty)
                      CornerBracketFrame(
                        topLeftColor: TacticalColors.gold,
                        bottomRightColor: TacticalColors.crimson,
                        cornerSize: 12,
                        strokeWidth: 2,
                        child: Image.network(
                          mvp.imageUrl,
                          width: 96,
                          height: 140,
                          fit: BoxFit.cover,
                        ),
                      ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          HudTag(
                            label: '${mvp.count}x JUGADA',
                            color: TacticalColors.gold,
                            filled: true,
                          ),
                          const SizedBox(height: 6),
                          Text(
                            mvp.nameEs.toUpperCase(),
                            style: TacticalTypography.display(size: 24),
                          ),
                          Text(
                            mvp.type,
                            style: TacticalTypography.mono(
                              size: 10,
                              color: TacticalColors.cyan,
                            ),
                          ),
                          if (mvp.atk != null) ...[
                            const SizedBox(height: 4),
                            Text(
                              'ATK ${mvp.atk} / DEF ${mvp.def ?? '?'}',
                              style: TacticalTypography.mono(
                                size: 11,
                                color: TacticalColors.crimson,
                              ),
                            ),
                          ],
                          const SizedBox(height: 10),
                          OutlinedButton.icon(
                            onPressed: () => launchUrl(
                              Uri.parse(mvp.officialUrl),
                              mode: LaunchMode.externalApplication,
                            ),
                            icon: const Icon(LucideIcons.externalLink, size: 13),
                            label: const Text('YGOPRODECK'),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
            ],
          ),
        ),

        if (top5.length > 1) ...[
          const SizedBox(height: 12),
          TacticalSurface(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'TOP 5 CARTAS DE TU DECK',
                  style: TacticalTypography.mono(size: 10),
                ),
                const SizedBox(height: 10),
                for (var i = 0; i < top5.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                '0${i + 1}  ${top5[i].nameEs.toUpperCase()}',
                                overflow: TextOverflow.ellipsis,
                                style: TacticalTypography.hud(size: 12),
                              ),
                            ),
                            Text(
                              '${top5[i].count}x',
                              style: TacticalTypography.mono(
                                size: 11,
                                color: TacticalColors.mint,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        LinearProgressIndicator(
                          value: (top5[i].count / maxCount).clamp(0.08, 1.0),
                          minHeight: 5,
                          backgroundColor: TacticalColors.arena,
                          color: TacticalColors.crimson,
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _KpiTile extends StatelessWidget {
  const _KpiTile({
    required this.icon,
    required this.color,
    required this.label,
    required this.value,
  });

  final IconData icon;
  final Color color;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return TacticalSurface(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            children: [
              Icon(icon, size: 14, color: color),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  label,
                  overflow: TextOverflow.ellipsis,
                  style: TacticalTypography.mono(size: 9),
                ),
              ),
            ],
          ),
          Text(
            value,
            style: TacticalTypography.display(size: 28, color: TacticalColors.bone),
          ),
        ],
      ),
    );
  }
}
