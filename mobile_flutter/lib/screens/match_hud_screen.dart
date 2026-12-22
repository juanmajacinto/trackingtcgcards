import 'dart:async';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import '../models/tcg_models.dart';
import '../services/database_service.dart';
import '../services/device_service.dart';
import '../services/foreground_scanner_service.dart';
import '../services/ygoprodeck_service.dart';
import '../theme/tactical_theme.dart';
import '../widgets/tactical_widgets.dart';
import 'assistant_scanner_screen.dart';

class MatchHudScreen extends StatefulWidget {
  const MatchHudScreen({
    super.key,
    required this.gameId,
    required this.profile,
  });

  final String gameId;
  final UserProfile profile;

  @override
  State<MatchHudScreen> createState() => _MatchHudScreenState();
}

class _MatchHudScreenState extends State<MatchHudScreen> {
  final TextEditingController _scoreCtrl = TextEditingController();
  Timer? _clockTimer;
  DateTime _now = DateTime.now();
  String _selectedScoreSlot = 'p1';
  String _playerFilter = 'all'; // all | p1 | p2
  bool _newestFirst = true;
  String? _lastNotifSignature;
  int _refreshNonce = 0;
  GameRoom? _cachedRoom;

  @override
  void initState() {
    super.initState();
    DeviceService.saveActiveSession(widget.gameId, 'player');
    _clockTimer = Timer.periodic(const Duration(milliseconds: 500), (_) {
      if (mounted) setState(() => _now = DateTime.now());
    });
  }

  Future<void> _forceRefreshRoom() async {
    DeviceService.feedbackCapture();
    final fresh = await DatabaseService.fetchGameRoomOnce(widget.gameId);
    if (!mounted) return;
    setState(() {
      if (fresh != null) _cachedRoom = fresh;
      _refreshNonce += 1;
    });
  }

  @override
  void dispose() {
    _clockTimer?.cancel();
    _scoreCtrl.dispose();
    super.dispose();
  }

  void _syncLiveNotification(GameRoom room) {
    if (room.status == 'finished') {
      if (_lastNotifSignature != 'FINISHED') {
        _lastNotifSignature = 'FINISHED';
        DeviceService.clearActiveSession();
        ForegroundScannerService.stop();
      }
      return;
    }
    final sig =
        '${room.status}|${room.turnState.turnNumber}|${room.p1.score}|${room.p2?.score}|${room.events.length}';
    if (sig != _lastNotifSignature) {
      _lastNotifSignature = sig;
      ForegroundScannerService.startOrUpdateMatchLiveNotification(room);
    }
  }

  Future<void> _showAbandonOrMinimizeDialog(GameRoom room) async {
    final isSolo = room.p2 == null;
    final choice = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          '¿SALIR DE LA PARTIDA?',
          style: TacticalTypography.display(size: 26, color: TacticalColors.crimson),
        ),
        content: Text(
          'La sala "${room.name}" está activa. Podés volver al menú sin cerrarla (seguirá corriendo en segundo plano en tu barra de notificaciones), o abandonar y rendirte${isSolo ? ' cerrando la práctica' : ' — se te dará por perdida la partida'}.',
          style: TacticalTypography.body(size: 13, color: TacticalColors.steel),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, 'stay'),
            child: Text('SEGUIR', style: TacticalTypography.hud(color: TacticalColors.steel)),
          ),
          OutlinedButton(
            onPressed: () => Navigator.pop(ctx, 'minimize'),
            style: OutlinedButton.styleFrom(
              foregroundColor: TacticalColors.cyan,
              side: const BorderSide(color: TacticalColors.cyan),
            ),
            child: const Text('MINIMIZAR'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, 'surrender'),
            child: Text(isSolo ? 'FINALIZAR' : 'RENDIRME'),
          ),
        ],
      ),
    );

    if (!mounted) return;
    if (choice == 'minimize') {
      Navigator.of(context).pop();
    } else if (choice == 'surrender') {
      await DatabaseService.abandonAndSurrenderMatch(room, widget.profile);
      await DeviceService.clearActiveSession();
      await ForegroundScannerService.stop();
      if (mounted) Navigator.of(context).pop();
    }
  }

  Future<void> _applyScore(GameRoom room, int sign) async {
    final amount = int.tryParse(_scoreCtrl.text.trim());
    if (amount == null || amount <= 0) return;
    final slot = (_selectedScoreSlot == 'p2' && room.p2 != null) ? 'p2' : 'p1';
    await DatabaseService.adjustPlayerScore(
      room: room,
      slot: slot,
      delta: sign * amount,
      changedByUid: widget.profile.uid,
    );
    _scoreCtrl.clear();
  }

  void _openQrSheet(GameRoom room) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => DefaultTabController(
        length: 2,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'CONECTAR DISPOSITIVOS',
                style: TacticalTypography.display(size: 26),
              ),
              const SizedBox(height: 12),
              TabBar(
                indicatorColor: TacticalColors.crimson,
                labelStyle: TacticalTypography.hud(size: 12),
                tabs: const [
                  Tab(text: 'ASISTENTE (CÁMARA)'),
                  Tab(text: 'JUGADOR 2'),
                ],
              ),
              SizedBox(
                height: 310,
                child: TabBarView(
                  children: [
                    Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Container(
                          color: Colors.white,
                          padding: const EdgeInsets.all(10),
                          child: QrImageView(
                            data: DatabaseService.buildPairAssistantUrl(
                              room.id,
                              room.pairingToken,
                            ),
                            size: 190,
                          ),
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'Escaneá con el 3er celular Android para vincular el Asistente.',
                          textAlign: TextAlign.center,
                          style: TacticalTypography.body(
                            size: 12,
                            color: TacticalColors.steel,
                          ),
                        ),
                      ],
                    ),
                    Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Container(
                          color: Colors.white,
                          padding: const EdgeInsets.all(10),
                          child: QrImageView(
                            data: DatabaseService.buildJoinRoomUrl(room.roomCode),
                            size: 190,
                          ),
                        ),
                        const SizedBox(height: 12),
                        HudTag(
                          label: 'CÓDIGO // ${room.roomCode}',
                          color: TacticalColors.gold,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openManualCardSheet(GameRoom room, String? mySlot) {
    final searchCtrl = TextEditingController();
    List<CardData> results = [];
    bool loading = false;

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          Future<void> runSearch(String q) async {
            if (q.trim().length < 2) {
              setSheetState(() => results = []);
              return;
            }
            setSheetState(() => loading = true);
            final found = await YgoProDeckService.searchCards(q);
            if (ctx.mounted) {
              setSheetState(() {
                results = found;
                loading = false;
              });
            }
          }

          return DraggableScrollableSheet(
            initialChildSize: 0.8,
            minChildSize: 0.5,
            maxChildSize: 0.92,
            expand: false,
            builder: (_, scrollCtrl) => Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'CARGAR CARTA MANUAL',
                    style: TacticalTypography.display(size: 26),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: searchCtrl,
                          autofocus: true,
                          decoration: const InputDecoration(
                            hintText: 'Dark Magician, Mago Oscuro, 46986414...',
                          ),
                          onSubmitted: runSearch,
                        ),
                      ),
                      const SizedBox(width: 8),
                      TacticalButton(
                        label: 'BUSCAR',
                        expanded: false,
                        loading: loading,
                        onPressed: () => runSearch(searchCtrl.text),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Expanded(
                    child: ListView.separated(
                      controller: scrollCtrl,
                      itemCount: results.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, i) {
                        final card = results[i];
                        return InkWell(
                          onTap: () async {
                            Navigator.pop(ctx);
                            await DatabaseService.logCardPlay(
                              room: room,
                              card: card,
                              source: 'manual',
                              explicitSlot: mySlot ?? room.turnState.activeSlot,
                            );
                          },
                          child: TacticalSurface(
                            padding: const EdgeInsets.all(10),
                            child: Row(
                              children: [
                                if (card.imageSmallUrl != null &&
                                    card.imageSmallUrl!.isNotEmpty)
                                  Image.network(
                                    card.imageSmallUrl!,
                                    width: 40,
                                    height: 58,
                                    fit: BoxFit.cover,
                                  ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        card.nameEs.toUpperCase(),
                                        style: TacticalTypography.hud(size: 13),
                                      ),
                                      Text(
                                        '${card.type}${card.atk != null ? ' · ATK ${card.atk}/DEF ${card.def ?? '?'}' : ''}',
                                        style: TacticalTypography.mono(size: 10),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  void _openCardDossier(GameRoom initialRoom, MatchEvent initialEvent) {
    if (initialEvent.card == null) return;
    final judgeCtrl = TextEditingController();
    bool asking = false;
    bool retryingAi = false;
    bool analyzingCtx = false;

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StreamBuilder<GameRoom?>(
        initialData: initialRoom,
        stream: DatabaseService.watchGameRoom(initialRoom.id),
        builder: (ctx, snap) {
          final room = snap.data ?? initialRoom;
          final event = room.events
                  .where((e) => e.id == initialEvent.id)
                  .firstOrNull ??
              initialEvent;
          final card = event.card ?? initialEvent.card!;

          return StatefulBuilder(
            builder: (ctx, setSheetState) {
              return DraggableScrollableSheet(
                initialChildSize: 0.88,
                minChildSize: 0.6,
                maxChildSize: 0.95,
                expand: false,
                builder: (_, scrollCtrl) => ListView(
                  controller: scrollCtrl,
                  padding: const EdgeInsets.all(18),
                  children: [
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          color: event.playedBySlot == 'p1'
                              ? TacticalColors.cobaltDeep
                              : event.playedBySlot == 'p2'
                                  ? TacticalColors.cyan
                                  : TacticalColors.gold,
                          child: Text(
                            event.playedBySlot == 'p1'
                                ? 'P1 · ${room.p1.displayName.toUpperCase()}'
                                : event.playedBySlot == 'p2' && room.p2 != null
                                    ? 'P2 · ${room.p2!.displayName.toUpperCase()}'
                                    : 'SIN ASIGNAR',
                            style: TacticalTypography.mono(
                              size: 10,
                              color: event.playedBySlot == 'p2'
                                  ? TacticalColors.arena
                                  : TacticalColors.bone,
                            ),
                          ),
                        ),
                        HudTag(
                          label: formatMatchMinute(event.matchElapsedSec),
                          color: TacticalColors.gold,
                        ),
                        HudTag(
                          label: 'TURNO ${event.turnNumber}',
                          color: event.playedBySlot == 'p1'
                              ? TacticalColors.cobalt
                              : event.playedBySlot == 'p2'
                                  ? TacticalColors.cyan
                                  : TacticalColors.gold,
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      card.officialTitle.toUpperCase(),
                      style: TacticalTypography.display(size: 30),
                    ),
                    const SizedBox(height: 14),
                    if (card.imageUrl.isNotEmpty)
                      Center(
                        child: Image.network(card.imageUrl, height: 220),
                      ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        OutlinedButton.icon(
                          onPressed: () => launchUrl(
                            Uri.parse(card.officialUrl),
                            mode: LaunchMode.externalApplication,
                          ),
                          icon: const Icon(LucideIcons.externalLink, size: 14),
                          label: const Text('YGOPRODECK'),
                        ),
                        if (card.extraUrl != null)
                          OutlinedButton.icon(
                            onPressed: () => launchUrl(
                              Uri.parse(card.extraUrl!),
                              mode: LaunchMode.externalApplication,
                            ),
                            icon: const Icon(LucideIcons.externalLink, size: 14),
                            label: const Text('KONAMI DB (ES)'),
                          ),
                        if (room.status != 'finished')
                          OutlinedButton.icon(
                            onPressed: () async {
                              final next =
                                  event.playedBySlot == 'p1' && room.p2 != null
                                      ? 'p2'
                                      : 'p1';
                              await DatabaseService.updateCardPlayedBy(
                                room.id,
                                event.id,
                                next,
                              );
                            },
                            icon: const Icon(LucideIcons.arrowLeftRight, size: 14),
                            label: const Text('CAMBIAR JUGADOR'),
                          ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    TacticalSurface(
                      leftAccentColor: TacticalColors.gold,
                      backgroundColor: TacticalColors.panel,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  'RESUMEN OFICIAL EN ESPAÑOL (CACHÉ)',
                                  style: TacticalTypography.mono(
                                    size: 10,
                                    color: TacticalColors.gold,
                                  ),
                                ),
                              ),
                              if (event.aiStatus != 'ready' && !retryingAi)
                                InkWell(
                                  onTap: () async {
                                    setSheetState(() => retryingAi = true);
                                    try {
                                      await DatabaseService.retryCardExplanation(
                                        room,
                                        event,
                                      );
                                    } finally {
                                      if (ctx.mounted) {
                                        setSheetState(() => retryingAi = false);
                                      }
                                    }
                                  },
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 6,
                                      vertical: 2,
                                    ),
                                    child: Text(
                                      'REINTENTAR ↻',
                                      style: TacticalTypography.mono(
                                        size: 9,
                                        color: TacticalColors.cyan,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          if (event.aiStatus == 'pending' || retryingAi)
                            Row(
                              children: [
                                const SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: TacticalColors.gold,
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    'Generando resumen oficial (se guarda en caché)...',
                                    style: TacticalTypography.body(size: 13),
                                  ),
                                ),
                              ],
                            )
                          else
                            Text(
                              (event.aiExplanationEs != null &&
                                      event.aiExplanationEs!.trim().isNotEmpty)
                                  ? event.aiExplanationEs!
                                  : card.descEn,
                              style: TacticalTypography.body(size: 13),
                            ),
                          const Divider(height: 20),
                          if (event.aiContextStatus == 'ready' &&
                              event.aiContextEs != null &&
                              event.aiContextEs!.isNotEmpty) ...[
                            Text(
                              '✦ CONTEXTO DE ESTE DUELO',
                              style: TacticalTypography.mono(
                                size: 10,
                                color: TacticalColors.mint,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              event.aiContextEs!,
                              style: TacticalTypography.body(size: 12),
                            ),
                          ] else if (event.aiContextStatus == 'pending' ||
                              analyzingCtx)
                            Row(
                              children: [
                                const SizedBox(
                                  width: 13,
                                  height: 13,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: TacticalColors.mint,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  'ANALIZANDO EN CONTEXTO DEL TURNO...',
                                  style: TacticalTypography.mono(
                                    size: 10,
                                    color: TacticalColors.mint,
                                  ),
                                ),
                              ],
                            )
                          else
                            OutlinedButton.icon(
                              onPressed: () async {
                                setSheetState(() => analyzingCtx = true);
                                try {
                                  await DatabaseService
                                      .analyzeCardInMatchContext(room, event);
                                } finally {
                                  if (ctx.mounted) {
                                    setSheetState(() => analyzingCtx = false);
                                  }
                                }
                              },
                              style: OutlinedButton.styleFrom(
                                foregroundColor: TacticalColors.mint,
                                side: BorderSide(
                                  color: TacticalColors.mint
                                      .withValues(alpha: 0.55),
                                ),
                              ),
                              icon: const Icon(LucideIcons.sparkles, size: 14),
                              label: const Text(
                                'ANALIZAR EN CONTEXTO DE ESTE DUELO',
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    TacticalSurface(
                      backgroundColor: TacticalColors.arena,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'TEXTO OFICIAL PSCT (EN)',
                            style: TacticalTypography.mono(size: 10),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            card.descEn,
                            style: TacticalTypography.body(
                              size: 12,
                              color: TacticalColors.bone.withValues(alpha: 0.9),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 14),
                    Text(
                      'PREGUNTAR AL JUEZ IA',
                      style: TacticalTypography.mono(
                        size: 10,
                        color: TacticalColors.gold,
                      ),
                    ),
                    const SizedBox(height: 8),
                    for (final msg in event.judgeMessages)
                      Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: msg.role == 'user'
                              ? TacticalColors.panel
                              : TacticalColors.arena,
                          border: Border(
                            left: BorderSide(
                              color: msg.role == 'user'
                                  ? TacticalColors.cyan
                                  : TacticalColors.gold,
                              width: 2.5,
                            ),
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              msg.role == 'user'
                                  ? (msg.authorName ?? 'JUGADOR').toUpperCase()
                                  : '⚖️ JUEZ IA',
                              style: TacticalTypography.mono(size: 9),
                            ),
                            const SizedBox(height: 4),
                            Text(msg.text, style: TacticalTypography.body(size: 13)),
                          ],
                        ),
                      ),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: judgeCtrl,
                            decoration: const InputDecoration(
                              hintText: '¿Se puede encadenar? ¿Niega o destruye?',
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        TacticalButton(
                          label: 'ENVIAR',
                          color: TacticalColors.gold,
                          textColor: TacticalColors.arena,
                          expanded: false,
                          loading: asking,
                          onPressed: () async {
                            final q = judgeCtrl.text.trim();
                            if (q.isEmpty) return;
                            setSheetState(() => asking = true);
                            try {
                              await DatabaseService.askJudgeOnEvent(
                                room: room,
                                event: event,
                                user: widget.profile,
                                question: q,
                              );
                              judgeCtrl.clear();
                            } finally {
                              if (ctx.mounted) setSheetState(() => asking = false);
                            }
                          },
                        ),
                      ],
                    ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }

  Future<void> _finishMatch(GameRoom room) async {
    String? winner;
    if (room.p2 != null && room.p1.score != room.p2!.score) {
      winner = room.p1.score > room.p2!.score ? 'p1' : 'p2';
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          'FINALIZAR SALA',
          style: TacticalTypography.display(size: 26),
        ),
        content: Text(
          'Se detendrán los relojes y el escáner y el historial quedará guardado.',
          style: TacticalTypography.body(color: TacticalColors.steel),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('CANCELAR'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('FINALIZAR'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await DatabaseService.finishGameRoom(
        room: room,
        endedByUid: widget.profile.uid,
        endedByRole: 'host',
        winner: winner,
        endReason: 'Finalizada por Host',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<GameRoom?>(
      key: ValueKey('match_stream_${widget.gameId}_$_refreshNonce'),
      initialData: _cachedRoom,
      stream: DatabaseService.watchGameRoom(widget.gameId),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting && snap.data == null) {
          return const Scaffold(
            body: Center(
              child: CircularProgressIndicator(color: TacticalColors.crimson),
            ),
          );
        }

        final room = snap.data;
        if (room == null) {
          return Scaffold(
            appBar: AppBar(),
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('No se encontró la sala.'),
                  const SizedBox(height: 12),
                  TacticalButton(
                    label: 'REINTENTAR',
                    expanded: false,
                    onPressed: _forceRefreshRoom,
                  ),
                ],
              ),
            ),
          );
        }
        _cachedRoom = room;

        _syncLiveNotification(room);

        final tcg = getTcgConfig(room.tcg);
        final isHost = room.hostUid == widget.profile.uid;
        final isFinished = room.status == 'finished';
        final mySlot = room.p1.uid == widget.profile.uid
            ? 'p1'
            : room.p2?.uid == widget.profile.uid
                ? 'p2'
                : null;

        final nowMs = _now.millisecondsSinceEpoch;
        final liveDelta = (room.status == 'active' &&
                room.turnState.turnStartedAt != null)
            ? (nowMs - room.turnState.turnStartedAt!).clamp(0, 86400000)
            : 0;
        final p1Ms =
            room.p1.timeMs + (room.turnState.activeSlot == 'p1' ? liveDelta : 0);
        final p2Ms = (room.p2?.timeMs ?? 0) +
            (room.turnState.activeSlot == 'p2' ? liveDelta : 0);
        final isMyTurn = mySlot != null &&
            room.turnState.activeSlot == mySlot &&
            room.status == 'active';

        var events = List<MatchEvent>.from(room.events);
        if (_playerFilter != 'all') {
          events = events.where((e) {
            if (e.kind == 'card') return e.playedBySlot == _playerFilter;
            if (e.kind == 'score' || e.kind == 'turn') return e.slot == _playerFilter;
            return e.turnOwnerSlot == _playerFilter;
          }).toList();
        }
        if (_newestFirst) {
          events.sort((a, b) => b.timestamp.compareTo(a.timestamp));
        }

        return PopScope(
          canPop: isFinished || room.status != 'active' || mySlot == null,
          onPopInvokedWithResult: (didPop, _) {
            if (!didPop && !isFinished && room.status == 'active' && mySlot != null) {
              _showAbandonOrMinimizeDialog(room);
            }
          },
          child: Scaffold(
          appBar: AppBar(
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  room.name.toUpperCase(),
                  style: TacticalTypography.display(size: 22),
                ),
                Text(
                  '${tcg.shortName} // #${room.roomCode}',
                  style: TacticalTypography.mono(
                    size: 10,
                    color: TacticalColors.gold,
                  ),
                ),
              ],
            ),
            actions: [
              if (!isFinished)
                IconButton(
                  tooltip: 'QRs de Sala y Asistente',
                  onPressed: () => _openQrSheet(room),
                  icon: const Icon(LucideIcons.qrCode, color: TacticalColors.cyan),
                ),
              if (!isFinished && isHost)
                IconButton(
                  tooltip: 'Usar este celular como Asistente',
                  onPressed: () async {
                    await DatabaseService.pairDeviceAsAssistant(
                      gameId: room.id,
                      user: widget.profile,
                    );
                    if (!context.mounted) return;
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => AssistantScannerScreen(
                          gameId: room.id,
                          profile: widget.profile,
                        ),
                      ),
                    );
                  },
                  icon: const Icon(LucideIcons.camera, color: TacticalColors.mint),
                ),
              if (!isFinished && isHost)
                IconButton(
                  tooltip: 'Finalizar sala',
                  onPressed: () => _finishMatch(room),
                  icon: const Icon(LucideIcons.flag, color: TacticalColors.crimson),
                ),
            ],
          ),
          body: TacticalBackdrop(
            child: RefreshIndicator(
              color: TacticalColors.crimson,
              backgroundColor: TacticalColors.slate,
              onRefresh: _forceRefreshRoom,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(12, 12, 12, 92),
              children: [
                // Scoreboard P1 Deep Blue vs P2 Cyan (Red/Green reserved strictly for -LP/+LP)
                TacticalSurface(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: GestureDetector(
                              onTap: () =>
                                  setState(() => _selectedScoreSlot = 'p1'),
                              child: Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: _selectedScoreSlot == 'p1'
                                      ? TacticalColors.cobaltDeep
                                          .withValues(alpha: 0.28)
                                      : const Color(0xFF111C33),
                                  border: Border.all(
                                    color: _selectedScoreSlot == 'p1'
                                        ? TacticalColors.cobalt
                                        : TacticalColors.hairline,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'P1 // ${room.p1.displayName.toUpperCase()}',
                                      overflow: TextOverflow.ellipsis,
                                      style: TacticalTypography.hud(
                                        size: 10,
                                        color: TacticalColors.cobaltLight,
                                      ),
                                    ),
                                    Text(
                                      '${room.p1.score}',
                                      style: TacticalTypography.display(size: 36),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: GestureDetector(
                              onTap: room.p2 != null
                                  ? () =>
                                      setState(() => _selectedScoreSlot = 'p2')
                                  : null,
                              child: Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: _selectedScoreSlot == 'p2' &&
                                          room.p2 != null
                                      ? TacticalColors.cyan
                                          .withValues(alpha: 0.14)
                                      : TacticalColors.panel,
                                  border: Border.all(
                                    color: _selectedScoreSlot == 'p2' &&
                                            room.p2 != null
                                        ? TacticalColors.cyan
                                        : TacticalColors.hairline,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'P2 // ${(room.p2?.displayName ?? 'ESPERANDO').toUpperCase()}',
                                      overflow: TextOverflow.ellipsis,
                                      style: TacticalTypography.hud(
                                        size: 10,
                                        color: TacticalColors.cyan,
                                      ),
                                    ),
                                    Text(
                                      '${room.p2?.score ?? room.initialScore}',
                                      style: TacticalTypography.display(size: 36),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (!isFinished) ...[
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            SizedBox(
                              width: 48,
                              height: 44,
                              child: ElevatedButton(
                                style: ElevatedButton.styleFrom(
                                  padding: EdgeInsets.zero,
                                  backgroundColor: TacticalColors.crimson,
                                ),
                                onPressed: () => _applyScore(room, -1),
                                child: const Icon(LucideIcons.minus, size: 20),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: TextField(
                                controller: _scoreCtrl,
                                keyboardType: TextInputType.number,
                                textAlign: TextAlign.center,
                                style: TacticalTypography.mono(
                                  size: 16,
                                  color: TacticalColors.bone,
                                ),
                                decoration: InputDecoration(
                                  hintText:
                                      'LP (${_selectedScoreSlot.toUpperCase()})',
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            SizedBox(
                              width: 48,
                              height: 44,
                              child: ElevatedButton(
                                style: ElevatedButton.styleFrom(
                                  padding: EdgeInsets.zero,
                                  backgroundColor: TacticalColors.mint,
                                  foregroundColor: TacticalColors.arena,
                                ),
                                onPressed: () => _applyScore(room, 1),
                                child: const Icon(LucideIcons.plus, size: 20),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            for (final p in tcg.scorePresets)
                              InkWell(
                                onTap: () => _scoreCtrl.text = '$p',
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 9,
                                    vertical: 5,
                                  ),
                                  decoration: BoxDecoration(
                                    color: TacticalColors.panel,
                                    border: Border.all(
                                      color: TacticalColors.hairline,
                                    ),
                                  ),
                                  child: Text(
                                    '$p',
                                    style: TacticalTypography.mono(
                                      size: 11,
                                      color: TacticalColors.bone,
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),

                const SizedBox(height: 10),

                // Chess-Clock Turn Bar
                TacticalSurface(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          HudTag(
                            label: room.turnState.turnNumber > 0
                                ? 'TURNO ${room.turnState.turnNumber.toString().padLeft(2, '0')}'
                                : 'PRE-DUEL',
                            color: TacticalColors.gold,
                          ),
                          Row(
                            children: [
                              HudTag(
                                label: 'P1 ${formatMsClock(p1Ms)}',
                                color: room.turnState.activeSlot == 'p1'
                                    ? TacticalColors.mint
                                    : TacticalColors.steel,
                              ),
                              if (room.p2 != null) ...[
                                const SizedBox(width: 6),
                                HudTag(
                                  label: 'P2 ${formatMsClock(p2Ms)}',
                                  color: room.turnState.activeSlot == 'p2'
                                      ? TacticalColors.mint
                                      : TacticalColors.steel,
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                      if (!isFinished && mySlot != null) ...[
                        const SizedBox(height: 10),
                        if (!isMyTurn)
                          TacticalButton(
                            label: room.status == 'lobby'
                                ? '¡ES MI TURNO! // INICIAR'
                                : '¡ES MI TURNO!',
                            icon: LucideIcons.play,
                            color: TacticalColors.mint,
                            textColor: TacticalColors.arena,
                            onPressed: () {
                              DeviceService.feedbackTurn();
                              DatabaseService.claimPlayerTurn(room, mySlot);
                            },
                          )
                        else
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 10,
                            ),
                            decoration: BoxDecoration(
                              color: TacticalColors.mint.withValues(alpha: 0.14),
                              border: Border.all(
                                color: TacticalColors.mint.withValues(alpha: 0.6),
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  'TU TURNO ACTIVO',
                                  style: TacticalTypography.hud(
                                    size: 12,
                                    color: TacticalColors.mint,
                                  ),
                                ),
                                if (room.p2 != null)
                                  TextButton(
                                    onPressed: () =>
                                        DatabaseService.claimPlayerTurn(
                                      room,
                                      mySlot == 'p1' ? 'p2' : 'p1',
                                    ),
                                    child: Text(
                                      'PASAR TURNO',
                                      style: TacticalTypography.hud(
                                        size: 11,
                                        color: TacticalColors.bone,
                                      ),
                                    ),
                                  )
                                else
                                  TextButton(
                                    onPressed: () =>
                                        DatabaseService.claimPlayerTurn(
                                      room,
                                      mySlot,
                                      allowSoloNext: true,
                                    ),
                                    child: Text(
                                      'SIGUIENTE TURNO (SOLO)',
                                      style: TacticalTypography.hud(
                                        size: 11,
                                        color: TacticalColors.gold,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                      ],
                    ],
                  ),
                ),

                const SizedBox(height: 14),

                // Timeline Header
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'MATCH LOG // ${events.length} EVENTOS',
                      style: TacticalTypography.mono(size: 10),
                    ),
                    TextButton(
                      onPressed: () =>
                          setState(() => _newestFirst = !_newestFirst),
                      child: Text(
                        _newestFirst ? '↓ RECIENTES' : '↑ CRONOLÓGICO',
                        style: TacticalTypography.mono(
                          size: 10,
                          color: TacticalColors.cyan,
                        ),
                      ),
                    ),
                  ],
                ),

                // Player Color Legend & Quick Filter Chips
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      _PlayerFilterChip(
                        label: 'TODOS',
                        accent: TacticalColors.bone,
                        active: _playerFilter == 'all',
                        activeText: TacticalColors.arena,
                        onTap: () => setState(() => _playerFilter = 'all'),
                      ),
                      _PlayerFilterChip(
                        label: 'P1 · ${room.p1.displayName.toUpperCase()}',
                        accent: TacticalColors.cobalt,
                        active: _playerFilter == 'p1',
                        activeText: TacticalColors.bone,
                        onTap: () => setState(() =>
                            _playerFilter = _playerFilter == 'p1' ? 'all' : 'p1'),
                      ),
                      if (room.p2 != null)
                        _PlayerFilterChip(
                          label: 'P2 · ${room.p2!.displayName.toUpperCase()}',
                          accent: TacticalColors.cyan,
                          active: _playerFilter == 'p2',
                          activeText: TacticalColors.arena,
                          onTap: () => setState(() =>
                              _playerFilter = _playerFilter == 'p2' ? 'all' : 'p2'),
                        ),
                    ],
                  ),
                ),

                // Events List (color-coded per player: P1 Deep Blue vs P2 Cyan)
                for (final ev in events) ...[
                  if (ev.kind == 'card' && ev.card != null)
                    Builder(
                      builder: (_) {
                        final isP1 = ev.playedBySlot == 'p1';
                        final isP2 = ev.playedBySlot == 'p2';
                        final accent = isP1
                            ? TacticalColors.cobalt
                            : isP2
                                ? TacticalColors.cyan
                                : TacticalColors.gold;
                        final pillBg = isP1
                            ? TacticalColors.cobaltDeep
                            : isP2
                                ? TacticalColors.cyan
                                : TacticalColors.gold;
                        final ownerName = isP1
                            ? 'P1 · ${room.p1.displayName.toUpperCase()}'
                            : isP2 && room.p2 != null
                                ? 'P2 · ${room.p2!.displayName.toUpperCase()}'
                                : 'SIN ASIGNAR';
                        final cardGradient = LinearGradient(
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                          colors: isP1
                              ? const [
                                  Color(0xFF172C59),
                                  Color(0xFF101D3B),
                                  Color(0xFF0B1224),
                                ]
                              : isP2
                                  ? const [
                                      Color(0xFF0A3746),
                                      Color(0xFF092431),
                                      Color(0xFF081722),
                                    ]
                                  : const [
                                      Color(0xFF2B2212),
                                      Color(0xFF1C170F),
                                      Color(0xFF14110D),
                                    ],
                        );

                        return Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: InkWell(
                            onTap: () => _openCardDossier(room, ev),
                            child: TacticalSurface(
                              leftAccentColor: accent,
                              leftAccentWidth: 4,
                              borderColor: accent.withValues(alpha: 0.48),
                              gradient: cardGradient,
                              padding: const EdgeInsets.all(10),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (ev.card!.imageSmallUrl != null &&
                                      ev.card!.imageSmallUrl!.isNotEmpty)
                                    Container(
                                      decoration: BoxDecoration(
                                        border: Border.all(
                                          color: accent.withValues(alpha: 0.7),
                                          width: 1.5,
                                        ),
                                      ),
                                      child: Image.network(
                                        ev.card!.imageSmallUrl!,
                                        width: 52,
                                        height: 76,
                                        fit: BoxFit.cover,
                                      ),
                                    ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Wrap(
                                          spacing: 6,
                                          runSpacing: 4,
                                          children: [
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                horizontal: 7,
                                                vertical: 2,
                                              ),
                                              color: pillBg,
                                              child: Text(
                                                ownerName,
                                                style: TacticalTypography.mono(
                                                  size: 9,
                                                  color: isP2
                                                      ? TacticalColors.arena
                                                      : TacticalColors.bone,
                                                ),
                                              ),
                                            ),
                                            HudTag(
                                              label: formatMatchMinute(
                                                ev.matchElapsedSec,
                                              ),
                                              color: TacticalColors.gold,
                                            ),
                                            HudTag(
                                              label: 'T${ev.turnNumber}',
                                              color: accent,
                                            ),
                                            if (ev.source == 'scanner')
                                              const HudTag(
                                                label: 'SCAN',
                                                color: TacticalColors.mint,
                                              )
                                            else if (ev.source == 'voice')
                                              const HudTag(
                                                label: '🎙 VOZ',
                                                color: TacticalColors.cyan,
                                              )
                                            else if (ev.source == 'manual')
                                              const HudTag(
                                                label: 'MANUAL',
                                                color: TacticalColors.steel,
                                              ),
                                          ],
                                        ),
                                        const SizedBox(height: 6),
                                        Text(
                                          ev.card!.officialTitle.toUpperCase(),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style:
                                              TacticalTypography.display(size: 22),
                                        ),
                                        const SizedBox(height: 6),
                                        Wrap(
                                          spacing: 6,
                                          runSpacing: 4,
                                          crossAxisAlignment:
                                              WrapCrossAlignment.center,
                                          children: [
                                            if (ev.card!.atk != null) ...[
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                  horizontal: 7,
                                                  vertical: 2,
                                                ),
                                                decoration: BoxDecoration(
                                                  color: TacticalColors.crimson
                                                      .withValues(alpha: 0.18),
                                                  border: Border.all(
                                                    color: TacticalColors.crimson
                                                        .withValues(alpha: 0.55),
                                                  ),
                                                ),
                                                child: Text(
                                                  'ATK ${ev.card!.atk}',
                                                  style: TacticalTypography.mono(
                                                    size: 11,
                                                    color: const Color(0xFFFF8A93),
                                                  ),
                                                ),
                                              ),
                                              if (ev.card!.def != null)
                                                Container(
                                                  padding:
                                                      const EdgeInsets.symmetric(
                                                    horizontal: 7,
                                                    vertical: 2,
                                                  ),
                                                  decoration: BoxDecoration(
                                                    color: TacticalColors.cyan
                                                        .withValues(alpha: 0.15),
                                                    border: Border.all(
                                                      color: TacticalColors.cyan
                                                          .withValues(alpha: 0.5),
                                                    ),
                                                  ),
                                                  child: Text(
                                                    'DEF ${ev.card!.def}',
                                                    style: TacticalTypography.mono(
                                                      size: 11,
                                                      color: const Color(0xFF66E3FF),
                                                    ),
                                                  ),
                                                ),
                                              if (ev.card!.level != null)
                                                HudTag(
                                                  label: '★${ev.card!.level}',
                                                  color: TacticalColors.gold,
                                                ),
                                            ] else
                                              HudTag(
                                                label: ev.card!.race != null
                                                    ? '${ev.card!.type.toUpperCase()} · ${ev.card!.race!.toUpperCase()}'
                                                    : ev.card!.type.toUpperCase(),
                                                color: TacticalColors.gold,
                                              ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    )
                  else if (ev.kind == 'score')
                    Builder(
                      builder: (_) {
                        final isP1 = ev.slot == 'p1';
                        final isP2 = ev.slot == 'p2';
                        final accent = isP1
                            ? TacticalColors.cobalt
                            : isP2
                                ? TacticalColors.cyan
                                : TacticalColors.gold;
                        final pillBg = isP1
                            ? TacticalColors.cobaltDeep
                            : isP2
                                ? TacticalColors.cyan
                                : TacticalColors.gold;
                        final positive = (ev.delta ?? 0) >= 0;
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: TacticalSurface(
                            leftAccentColor: accent,
                            leftAccentWidth: 4,
                            borderColor: accent.withValues(alpha: 0.38),
                            backgroundColor: isP1
                                ? const Color(0xFF101C36)
                                : isP2
                                    ? const Color(0xFF0A2735)
                                    : TacticalColors.slate,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                  color: pillBg,
                                  child: Text(
                                    isP1 ? 'P1' : isP2 ? 'P2' : 'LP',
                                    style: TacticalTypography.mono(
                                      size: 9,
                                      color: isP2
                                          ? TacticalColors.arena
                                          : TacticalColors.bone,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    '${ev.playerName} ${positive ? '+${ev.delta}' : ev.delta} ${tcg.scoreLabel}',
                                    overflow: TextOverflow.ellipsis,
                                    style: TacticalTypography.mono(
                                      size: 11,
                                      color: positive
                                          ? TacticalColors.mint
                                          : TacticalColors.crimson,
                                    ),
                                  ),
                                ),
                                Text(
                                  '${ev.previousScore} → ${ev.newScore}',
                                  style: TacticalTypography.mono(
                                    size: 11,
                                    color: TacticalColors.bone,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    )
                  else if (ev.kind == 'turn')
                    Builder(
                      builder: (_) {
                        final isP1 = ev.slot == 'p1';
                        final isP2 = ev.slot == 'p2';
                        final accent = isP1
                            ? TacticalColors.cobalt
                            : isP2
                                ? TacticalColors.cyan
                                : TacticalColors.gold;
                        final textColor = isP1
                            ? TacticalColors.cobaltLight
                            : isP2
                                ? TacticalColors.cyan
                                : TacticalColors.gold;
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 7,
                            ),
                            decoration: BoxDecoration(
                              color: isP1
                                  ? TacticalColors.cobaltDeep
                                      .withValues(alpha: 0.24)
                                  : accent.withValues(alpha: 0.16),
                              border: Border.all(
                                color: accent.withValues(alpha: 0.5),
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    '⏱ TURNO ${ev.turnNumber} // ${isP1 ? 'P1 · ' : isP2 ? 'P2 · ' : ''}${(ev.playerName ?? '').toUpperCase()}',
                                    overflow: TextOverflow.ellipsis,
                                    style: TacticalTypography.mono(
                                      size: 10,
                                      color: textColor,
                                    ),
                                  ),
                                ),
                                Text(
                                  formatMatchMinute(ev.matchElapsedSec),
                                  style: TacticalTypography.mono(
                                    size: 10,
                                    color: TacticalColors.bone,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    )
                  else
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        color: TacticalColors.panel.withValues(alpha: 0.6),
                        child: Text(
                          ev.text ?? '',
                          style: TacticalTypography.mono(size: 10),
                        ),
                      ),
                    ),
                ],
              ],
            ),
            ),
          ),
          bottomNavigationBar: isFinished
              ? null
              : SafeArea(
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: const BoxDecoration(
                      color: TacticalColors.slate,
                      border: Border(
                        top: BorderSide(color: TacticalColors.hairline),
                      ),
                    ),
                    child: TacticalButton(
                      label: 'CARGAR CARTA MANUAL',
                      icon: LucideIcons.plus,
                      onPressed: () => _openManualCardSheet(room, mySlot),
                    ),
                  ),
                ),
        ),
        );
      },
    );
  }
}

class _PlayerFilterChip extends StatelessWidget {
  const _PlayerFilterChip({
    required this.label,
    required this.accent,
    required this.active,
    required this.activeText,
    required this.onTap,
  });

  final String label;
  final Color accent;
  final bool active;
  final Color activeText;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
        decoration: BoxDecoration(
          color: active ? accent : accent.withValues(alpha: 0.14),
          border: Border.all(
            color: active ? accent : accent.withValues(alpha: 0.45),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 7,
              height: 7,
              color: active ? activeText : accent,
            ),
            const SizedBox(width: 6),
            Text(
              label,
              style: TacticalTypography.mono(
                size: 10,
                color: active ? activeText : accent,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
