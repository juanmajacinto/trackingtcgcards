import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../models/tcg_models.dart';
import '../services/database_service.dart';
import '../services/device_service.dart';
import '../theme/tactical_theme.dart';
import '../widgets/stats_view.dart';
import '../widgets/tactical_widgets.dart';
import 'assistant_scanner_screen.dart';
import 'match_hud_screen.dart';
import 'qr_scanner_screen.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key, required this.profile});

  final UserProfile profile;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  int _tabIndex = 0;
  final _joinCodeCtrl = TextEditingController();
  final _friendSearchCtrl = TextEditingController();
  bool _busy = false;
  ({String gameId, String mode})? _resumeSession;
  int _refreshNonce = 0;
  List<FriendRecord>? _cachedFriends;
  List<UserGameSummary>? _cachedGames;
  UserStats? _cachedStats;
  final Set<String> _syncedStatsGameIds = {};

  void _triggerPendingStatsSync(List<UserGameSummary> games) {
    final pending = games
        .where((g) =>
            g.status == 'finished' &&
            (g.role == 'host' || g.role == 'player') &&
            !_syncedStatsGameIds.contains(g.gameId))
        .toList();
    if (pending.isEmpty) return;
    for (final g in pending) {
      _syncedStatsGameIds.add(g.gameId);
    }
    DatabaseService.syncMyPendingStats(widget.profile.uid, pending);
  }

  @override
  void initState() {
    super.initState();
    DeviceService.loadActiveSession().then((s) {
      if (mounted && s != null) setState(() => _resumeSession = s);
    });
  }

  Future<void> _forceRefreshDashboard() async {
    DeviceService.feedbackCapture();
    try {
      final results = await Future.wait([
        DatabaseService.fetchFriendsOnce(widget.profile.uid),
        DatabaseService.fetchUserGamesOnce(widget.profile.uid),
        DatabaseService.fetchUserStatsOnce(widget.profile.uid),
      ]);
      if (!mounted) return;
      setState(() {
        _cachedFriends = results[0] as List<FriendRecord>;
        _cachedGames = results[1] as List<UserGameSummary>;
        _cachedStats = results[2] as UserStats?;
        _refreshNonce += 1;
      });
      _showSnack('DATOS SINCRONIZADOS DESDE FIREBASE');
    } catch (_) {
      _showSnack('NO SE PUDO ACTUALIZAR — VERIFICÁ TU CONEXIÓN', error: true);
    }
  }

  @override
  void dispose() {
    _joinCodeCtrl.dispose();
    _friendSearchCtrl.dispose();
    super.dispose();
  }

  void _showSnack(String msg, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        backgroundColor: error ? TacticalColors.crimson : TacticalColors.slate,
        content: Text(
          msg,
          style: TacticalTypography.hud(
            size: 12,
            color: error ? TacticalColors.bone : TacticalColors.mint,
          ),
        ),
      ),
    );
  }

  Future<void> _signOut() async {
    try {
      await GoogleSignIn().signOut();
    } catch (_) {}
    await FirebaseAuth.instance.signOut();
  }

  Future<void> _scanQrAndRoute() async {
    final result = await Navigator.of(context).push<
        ({String type, String? roomCode, String? gameId, String? token})>(
      MaterialPageRoute(builder: (_) => const QrScannerScreen()),
    );
    if (result == null || !mounted) return;

    try {
      if (result.type == 'pair' && result.gameId != null) {
        final room = await DatabaseService.pairDeviceAsAssistant(
          gameId: result.gameId!,
          token: result.token,
          user: widget.profile,
        );
        if (!mounted) return;
        _showSnack('VINCULADO COMO ASISTENTE // ${room.name.toUpperCase()}');
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => AssistantScannerScreen(
              gameId: room.id,
              profile: widget.profile,
            ),
          ),
        );
      } else if (result.type == 'join' && result.roomCode != null) {
        await _joinByCode(result.roomCode!);
      }
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

  Future<void> _joinByCode(String code) async {
    if (code.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      final info = await DatabaseService.findRoomByCode(code);
      if (info == null) {
        throw Exception('No existe ninguna sala con código ${code.toUpperCase()}.');
      }
      await DatabaseService.joinRoomAsPlayer(
        info.gameId,
        widget.profile,
        roomCode: info.roomCode,
        initialScoreHint: info.initialScore,
      );
      _joinCodeCtrl.clear();
      if (!mounted) return;
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => MatchHudScreen(
            gameId: info.gameId,
            profile: widget.profile,
          ),
        ),
      );
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _openCreateRoomModal(List<FriendRecord> friends) {
    final nameCtrl = TextEditingController(text: 'Duelo en casa');
    final scoreCtrl = TextEditingController(text: '8000');
    String selectedTcg = 'yugioh';
    final selectedFriends = <String>{};
    bool creating = false;

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(
            18,
            18,
            18,
            MediaQuery.of(ctx).viewInsets.bottom + 24,
          ),
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'CREAR NUEVA SALA',
                  style: TacticalTypography.display(size: 28),
                ),
                const SizedBox(height: 14),
                Text('NOMBRE DE LA SALA', style: TacticalTypography.mono(size: 10)),
                const SizedBox(height: 6),
                TextField(controller: nameCtrl),
                const SizedBox(height: 14),
                Text('UNIVERSO TCG', style: TacticalTypography.mono(size: 10)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final u in kTcgUniverses)
                      GestureDetector(
                        onTap: u.available
                            ? () => setSheet(() {
                                  selectedTcg = u.id;
                                  scoreCtrl.text = '${u.defaultInitialScore}';
                                })
                            : null,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          decoration: BoxDecoration(
                            color: selectedTcg == u.id
                                ? TacticalColors.crimson.withValues(alpha: 0.2)
                                : TacticalColors.panel,
                            border: Border.all(
                              color: selectedTcg == u.id
                                  ? TacticalColors.crimson
                                  : TacticalColors.hairline,
                            ),
                          ),
                          child: Text(
                            u.available ? u.name.toUpperCase() : '${u.shortName} (PRONTO)',
                            style: TacticalTypography.hud(
                              size: 11,
                              color: u.available
                                  ? TacticalColors.bone
                                  : TacticalColors.steel,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 14),
                Text(
                  'PUNTOS INICIALES (${getTcgConfig(selectedTcg).scoreLabel})',
                  style: TacticalTypography.mono(size: 10),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: scoreCtrl,
                  keyboardType: TextInputType.number,
                ),
                if (friends.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  Text('INVITAR AMIGOS', style: TacticalTypography.mono(size: 10)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final f in friends)
                        FilterChip(
                          label: Text(f.displayName),
                          selected: selectedFriends.contains(f.uid),
                          onSelected: (v) => setSheet(() {
                            if (v) {
                              selectedFriends.add(f.uid);
                            } else {
                              selectedFriends.remove(f.uid);
                            }
                          }),
                        ),
                    ],
                  ),
                ],
                const SizedBox(height: 18),
                TacticalButton(
                  label: creating ? 'CREANDO...' : 'DESPLEGAR SALA',
                  loading: creating,
                  onPressed: () async {
                    final score = int.tryParse(scoreCtrl.text.trim()) ?? 8000;
                    setSheet(() => creating = true);
                    try {
                      final gameId = await DatabaseService.createGameRoom(
                        host: widget.profile,
                        name: nameCtrl.text,
                        tcg: selectedTcg,
                        initialScore: score > 0 ? score : 8000,
                        invitedFriendUids: selectedFriends.toList(),
                      );
                      if (ctx.mounted) Navigator.pop(ctx);
                      if (!mounted) return;
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => MatchHudScreen(
                            gameId: gameId,
                            profile: widget.profile,
                          ),
                        ),
                      );
                    } finally {
                      if (ctx.mounted) setSheet(() => creating = false);
                    }
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _sendFriendReq() async {
    final term = _friendSearchCtrl.text.trim();
    if (term.isEmpty) return;
    try {
      final found = await DatabaseService.findUserByEmailOrCode(term);
      if (found == null) {
        _showSnack('Usuario no encontrado (debe iniciar sesión al menos una vez).',
            error: true);
        return;
      }
      await DatabaseService.sendFriendRequest(widget.profile, found);
      _friendSearchCtrl.clear();
      _showSnack('SOLICITUD ENVIADA A ${found.displayName.toUpperCase()}');
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<FriendRecord>>(
      key: ValueKey('friends_$_refreshNonce'),
      initialData: _cachedFriends,
      stream: DatabaseService.watchFriends(widget.profile.uid),
      builder: (context, friendsSnap) {
        if (friendsSnap.hasData) _cachedFriends = friendsSnap.data;
        final friends = friendsSnap.data ?? const <FriendRecord>[];
        return Scaffold(
          body: TacticalBackdrop(
            child: SafeArea(
              child: Column(
                children: [
                  // Top Profile Bar
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
                    child: TacticalSurface(
                      leftAccentColor: TacticalColors.crimson,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 10,
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 19,
                            backgroundColor: TacticalColors.crimson,
                            backgroundImage: widget.profile.photoURL != null
                                ? NetworkImage(widget.profile.photoURL!)
                                : null,
                            child: widget.profile.photoURL == null
                                ? Text(widget.profile.displayName[0].toUpperCase())
                                : null,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  widget.profile.displayName.toUpperCase(),
                                  overflow: TextOverflow.ellipsis,
                                  style: TacticalTypography.hud(size: 14),
                                ),
                                GestureDetector(
                                  onTap: () {
                                    Clipboard.setData(
                                      ClipboardData(text: widget.profile.friendCode),
                                    );
                                    _showSnack('CÓDIGO COPIADO: ${widget.profile.friendCode}');
                                  },
                                  child: Text(
                                    'ID // ${widget.profile.friendCode}  (TOCAR PARA COPIAR)',
                                    style: TacticalTypography.mono(
                                      size: 10,
                                      color: TacticalColors.gold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            onPressed: _signOut,
                            icon: const Icon(LucideIcons.logOut, size: 18),
                            color: TacticalColors.steel,
                          ),
                        ],
                      ),
                    ),
                  ),

                  // Room Invites Banner
                  StreamBuilder<List<RoomInviteModel>>(
                    stream: DatabaseService.watchRoomInvites(widget.profile.uid),
                    builder: (_, invSnap) {
                      final invites = invSnap.data ?? const <RoomInviteModel>[];
                      if (invites.isEmpty) return const SizedBox.shrink();
                      return Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 4,
                        ),
                        child: Column(
                          children: [
                            for (final inv in invites)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 6),
                                child: TacticalSurface(
                                  leftAccentColor: TacticalColors.gold,
                                  padding: const EdgeInsets.all(12),
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              'INVITACIÓN // ${inv.fromName.toUpperCase()}',
                                              style: TacticalTypography.mono(
                                                size: 10,
                                                color: TacticalColors.gold,
                                              ),
                                            ),
                                            Text(
                                              inv.roomName.toUpperCase(),
                                              style: TacticalTypography.display(
                                                size: 20,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      TacticalButton(
                                        label: 'ENTRAR',
                                        color: TacticalColors.mint,
                                        textColor: TacticalColors.arena,
                                        expanded: false,
                                        onPressed: () async {
                                          await DatabaseService.joinRoomAsPlayer(
                                            inv.gameId,
                                            widget.profile,
                                            roomCode: inv.roomCode,
                                          );
                                          if (!context.mounted) return;
                                          Navigator.of(context).push(
                                            MaterialPageRoute(
                                              builder: (_) => MatchHudScreen(
                                                gameId: inv.gameId,
                                                profile: widget.profile,
                                              ),
                                            ),
                                          );
                                        },
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                          ],
                        ),
                      );
                    },
                  ),

                  // Tactical Tabs (4 tabs: ARENA, AMIGOS, STATS, LOGS)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                    child: Row(
                      children: [
                        _TabBtn(
                          label: 'ARENA',
                          icon: LucideIcons.swords,
                          active: _tabIndex == 0,
                          onTap: () => setState(() => _tabIndex = 0),
                        ),
                        const SizedBox(width: 5),
                        _TabBtn(
                          label: 'AMIGOS',
                          icon: LucideIcons.users,
                          active: _tabIndex == 1,
                          onTap: () => setState(() => _tabIndex = 1),
                        ),
                        const SizedBox(width: 5),
                        _TabBtn(
                          label: 'STATS',
                          icon: LucideIcons.chartColumn,
                          active: _tabIndex == 2,
                          activeColor: TacticalColors.gold,
                          activeTextColor: TacticalColors.arena,
                          onTap: () => setState(() => _tabIndex = 2),
                        ),
                        const SizedBox(width: 5),
                        _TabBtn(
                          label: 'LOGS',
                          icon: LucideIcons.history,
                          active: _tabIndex == 3,
                          onTap: () => setState(() => _tabIndex = 3),
                        ),
                      ],
                    ),
                  ),

                  // Tab Body
                  Expanded(
                    child: StreamBuilder<List<UserGameSummary>>(
                      key: ValueKey('games_$_refreshNonce'),
                      initialData: _cachedGames,
                      stream: DatabaseService.watchUserGames(widget.profile.uid),
                      builder: (_, gamesSnap) {
                        if (gamesSnap.hasData) {
                          _cachedGames = gamesSnap.data;
                          _triggerPendingStatsSync(gamesSnap.data!);
                        }
                        final loadingGames =
                            gamesSnap.connectionState == ConnectionState.waiting &&
                            !gamesSnap.hasData;
                        final allGames = gamesSnap.data ?? const <UserGameSummary>[];
                        final activeGames =
                            allGames.where((g) => g.status != 'finished').toList();
                        final finishedGames =
                            allGames.where((g) => g.status == 'finished').toList();

                        if (_tabIndex == 0) {
                          final resumeMatch = _resumeSession != null
                              ? activeGames
                                  .where((g) => g.gameId == _resumeSession!.gameId)
                                  .firstOrNull
                              : null;

                          return RefreshIndicator(
                            color: TacticalColors.crimson,
                            backgroundColor: TacticalColors.slate,
                            onRefresh: _forceRefreshDashboard,
                            child: ListView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.all(14),
                              children: [
                              if (resumeMatch != null) ...[
                                TacticalSurface(
                                  leftAccentColor: TacticalColors.cyan,
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              'SESIÓN ACTIVA DETECTADA',
                                              style: TacticalTypography.mono(
                                                size: 10,
                                                color: TacticalColors.cyan,
                                              ),
                                            ),
                                            Text(
                                              resumeMatch.name.toUpperCase(),
                                              style: TacticalTypography.display(size: 20),
                                            ),
                                          ],
                                        ),
                                      ),
                                      TacticalButton(
                                        label: 'RETOMAR',
                                        color: TacticalColors.cyan,
                                        textColor: TacticalColors.arena,
                                        expanded: false,
                                        onPressed: () {
                                          final isAsst =
                                              _resumeSession?.mode == 'assistant';
                                          Navigator.of(context).push(
                                            MaterialPageRoute(
                                              builder: (_) => isAsst
                                                  ? AssistantScannerScreen(
                                                      gameId: resumeMatch.gameId,
                                                      profile: widget.profile,
                                                    )
                                                  : MatchHudScreen(
                                                      gameId: resumeMatch.gameId,
                                                      profile: widget.profile,
                                                    ),
                                            ),
                                          );
                                        },
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 10),
                              ],
                              // PRIMARY HERO CTA FOR ANDROID 3RD PHONE: SCAN QR
                              TacticalButton(
                                label: 'ESCANEAR QR (ASISTENTE / SALA)',
                                icon: LucideIcons.qrCode,
                                color: TacticalColors.mint,
                                textColor: TacticalColors.arena,
                                onPressed: _scanQrAndRoute,
                              ),
                              const SizedBox(height: 10),
                              TacticalButton(
                                label: 'CREAR NUEVA SALA',
                                icon: LucideIcons.plus,
                                color: TacticalColors.crimson,
                                onPressed: () => _openCreateRoomModal(friends),
                              ),
                              const SizedBox(height: 14),
                              TacticalSurface(
                                padding: const EdgeInsets.all(12),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'UNIRSE CON CÓDIGO DE SALA',
                                      style: TacticalTypography.mono(size: 10),
                                    ),
                                    const SizedBox(height: 8),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: TextField(
                                            controller: _joinCodeCtrl,
                                            textCapitalization:
                                                TextCapitalization.characters,
                                            decoration: const InputDecoration(
                                              hintText: 'EJ: A7K9P2',
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        TacticalButton(
                                          label: 'ENTRAR',
                                          color: TacticalColors.bone,
                                          textColor: TacticalColors.arena,
                                          expanded: false,
                                          loading: _busy,
                                          onPressed: () =>
                                              _joinByCode(_joinCodeCtrl.text),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 16),
                              Text(
                                'SALAS ACTIVAS // ${activeGames.length}',
                                style: TacticalTypography.mono(size: 10),
                              ),
                              const SizedBox(height: 8),
                              if (loadingGames)
                                const Padding(
                                  padding: EdgeInsets.symmetric(vertical: 20),
                                  child: Center(
                                    child: CircularProgressIndicator(
                                      color: TacticalColors.crimson,
                                    ),
                                  ),
                                )
                              else if (activeGames.isEmpty)
                                TacticalSurface(
                                  child: Text(
                                    'Sin salas activas. Escaneá el QR de Asistente desde tu navegador o creá una sala nueva.',
                                    style: TacticalTypography.body(
                                      size: 12,
                                      color: TacticalColors.steel,
                                    ),
                                  ),
                                )
                              else
                                for (final g in activeGames)
                                  Padding(
                                    padding: const EdgeInsets.only(bottom: 10),
                                    child: TacticalSurface(
                                      leftAccentColor: TacticalColors.mint,
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            children: [
                                              HudTag(
                                                label: g.status == 'lobby'
                                                    ? 'LOBBY'
                                                    : 'LIVE',
                                                color: TacticalColors.mint,
                                              ),
                                              const SizedBox(width: 6),
                                              HudTag(
                                                label: '#${g.roomCode}',
                                                color: TacticalColors.gold,
                                              ),
                                            ],
                                          ),
                                          const SizedBox(height: 6),
                                          Text(
                                            g.name.toUpperCase(),
                                            style: TacticalTypography.display(
                                              size: 22,
                                            ),
                                          ),
                                          Text(
                                            '${g.p1Name} (${g.p1Score}) vs ${g.p2Name} (${g.p2Score}) · ${g.cardCount} cartas',
                                            style: TacticalTypography.body(
                                              size: 12,
                                              color: TacticalColors.steel,
                                            ),
                                          ),
                                          const SizedBox(height: 10),
                                          Row(
                                            children: [
                                              Expanded(
                                                child: TacticalButton(
                                                  label: 'ENTRAR AL HUD',
                                                  onPressed: () =>
                                                      Navigator.of(context).push(
                                                    MaterialPageRoute(
                                                      builder: (_) =>
                                                          MatchHudScreen(
                                                        gameId: g.gameId,
                                                        profile: widget.profile,
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                              if (g.role == 'host' ||
                                                  g.role == 'assistant') ...[
                                                const SizedBox(width: 8),
                                                TacticalButton(
                                                  label: 'ASISTENTE',
                                                  icon: LucideIcons.camera,
                                                  color: TacticalColors.mint,
                                                  textColor: TacticalColors.arena,
                                                  expanded: false,
                                                  onPressed: () async {
                                                    await DatabaseService
                                                        .pairDeviceAsAssistant(
                                                      gameId: g.gameId,
                                                      user: widget.profile,
                                                    );
                                                    if (!context.mounted) return;
                                                    Navigator.of(context).push(
                                                      MaterialPageRoute(
                                                        builder: (_) =>
                                                            AssistantScannerScreen(
                                                          gameId: g.gameId,
                                                          profile:
                                                              widget.profile,
                                                        ),
                                                      ),
                                                    );
                                                  },
                                                ),
                                              ],
                                            ],
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                            ],
                          ),
                          );
                        }

                        if (_tabIndex == 1) {
                          return RefreshIndicator(
                            color: TacticalColors.crimson,
                            backgroundColor: TacticalColors.slate,
                            onRefresh: _forceRefreshDashboard,
                            child: ListView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.all(14),
                              children: [
                              TacticalSurface(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'AGREGAR AMIGO POR MAIL O CÓDIGO',
                                      style: TacticalTypography.mono(
                                        size: 10,
                                        color: TacticalColors.gold,
                                      ),
                                    ),
                                    const SizedBox(height: 8),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: TextField(
                                            controller: _friendSearchCtrl,
                                            decoration: const InputDecoration(
                                              hintText: 'email@gmail.com o TCG-XXXX',
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        TacticalButton(
                                          label: 'ENVIAR',
                                          color: TacticalColors.gold,
                                          textColor: TacticalColors.arena,
                                          expanded: false,
                                          onPressed: _sendFriendReq,
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 12),
                              StreamBuilder<List<FriendRequestModel>>(
                                stream: DatabaseService.watchFriendRequests(
                                  widget.profile.uid,
                                ),
                                builder: (_, reqSnap) {
                                  final reqs =
                                      reqSnap.data ?? const <FriendRequestModel>[];
                                  if (reqs.isEmpty) return const SizedBox.shrink();
                                  return Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'SOLICITUDES // ${reqs.length}',
                                        style: TacticalTypography.mono(
                                          size: 10,
                                          color: TacticalColors.gold,
                                        ),
                                      ),
                                      const SizedBox(height: 6),
                                      for (final r in reqs)
                                        Padding(
                                          padding: const EdgeInsets.only(bottom: 8),
                                          child: TacticalSurface(
                                            leftAccentColor: TacticalColors.gold,
                                            child: Row(
                                              children: [
                                                Expanded(
                                                  child: Column(
                                                    crossAxisAlignment:
                                                        CrossAxisAlignment.start,
                                                    children: [
                                                      Text(
                                                        r.fromName.toUpperCase(),
                                                        style: TacticalTypography.hud(),
                                                      ),
                                                      Text(
                                                        r.fromEmail,
                                                        style: TacticalTypography.body(
                                                          size: 11,
                                                          color: TacticalColors.steel,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                                TextButton(
                                                  onPressed: () => DatabaseService
                                                      .rejectFriendRequest(
                                                    widget.profile.uid,
                                                    r.fromUid,
                                                  ),
                                                  child: const Text('NO'),
                                                ),
                                                TacticalButton(
                                                  label: 'OK',
                                                  color: TacticalColors.mint,
                                                  textColor: TacticalColors.arena,
                                                  expanded: false,
                                                  onPressed: () => DatabaseService
                                                      .acceptFriendRequest(
                                                    widget.profile,
                                                    r,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ),
                                      const SizedBox(height: 10),
                                    ],
                                  );
                                },
                              ),
                              Text(
                                'MIS AMIGOS // ${friends.length}',
                                style: TacticalTypography.mono(size: 10),
                              ),
                              const SizedBox(height: 8),
                              for (final f in friends)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: TacticalSurface(
                                    child: Row(
                                      children: [
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                f.displayName.toUpperCase(),
                                                style: TacticalTypography.hud(),
                                              ),
                                              Text(
                                                f.email,
                                                style: TacticalTypography.body(
                                                  size: 11,
                                                  color: TacticalColors.steel,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          );
                        }

                        // TAB 2: STATS
                        if (_tabIndex == 2) {
                          return StreamBuilder<UserStats?>(
                            key: ValueKey('stats_$_refreshNonce'),
                            initialData: _cachedStats,
                            stream: DatabaseService.watchUserStats(widget.profile.uid),
                            builder: (_, statsSnap) {
                              if (statsSnap.hasData) _cachedStats = statsSnap.data;
                              return RefreshIndicator(
                                color: TacticalColors.gold,
                                backgroundColor: TacticalColors.slate,
                                onRefresh: _forceRefreshDashboard,
                                child: FlutterStatsView(
                                  stats: statsSnap.data,
                                  finishedGames: finishedGames,
                                  myUid: widget.profile.uid,
                                ),
                              );
                            },
                          );
                        }

                        // TAB 3: HISTORY / LOGS (Green Win / Red Loss per player!)
                        return RefreshIndicator(
                          color: TacticalColors.crimson,
                          backgroundColor: TacticalColors.slate,
                          onRefresh: _forceRefreshDashboard,
                          child: ListView(
                            physics: const AlwaysScrollableScrollPhysics(),
                            padding: const EdgeInsets.all(14),
                            children: [
                              if (loadingGames)
                                const Padding(
                                  padding: EdgeInsets.symmetric(vertical: 28),
                                  child: Center(
                                    child: CircularProgressIndicator(
                                      color: TacticalColors.crimson,
                                    ),
                                  ),
                                )
                              else if (finishedGames.isEmpty)
                              TacticalSurface(
                                child: Text(
                                  'Todavía no finalizaste ninguna partida.',
                                  style: TacticalTypography.body(
                                    color: TacticalColors.steel,
                                  ),
                                ),
                              )
                            else
                              for (final g in finishedGames)
                                Builder(
                                  builder: (_) {
                                    final outcome = g.myResult ??
                                        (g.winner == 'draw'
                                            ? 'draw'
                                            : (g.winner == 'p1' &&
                                                        g.p1Uid ==
                                                            widget.profile.uid) ||
                                                    (g.winner == 'p2' &&
                                                        g.p2Uid ==
                                                            widget.profile.uid)
                                                ? 'win'
                                                : (g.winner == 'p1' &&
                                                            g.p2Uid ==
                                                                widget
                                                                    .profile
                                                                    .uid) ||
                                                        (g.winner == 'p2' &&
                                                            g.p1Uid ==
                                                                widget
                                                                    .profile
                                                                    .uid)
                                                    ? 'loss'
                                                    : 'neutral');
                                    final accent = outcome == 'win'
                                        ? TacticalColors.mint
                                        : outcome == 'loss'
                                            ? TacticalColors.crimson
                                            : outcome == 'draw'
                                                ? TacticalColors.gold
                                                : TacticalColors.steel;
                                    final badgeLabel = outcome == 'win'
                                        ? 'VICTORIA'
                                        : outcome == 'loss'
                                            ? 'DERROTA'
                                            : outcome == 'draw'
                                                ? 'EMPATE'
                                                : 'FINALIZADA';

                                    return Padding(
                                      padding: const EdgeInsets.only(bottom: 10),
                                      child: InkWell(
                                        onTap: () => Navigator.of(context).push(
                                          MaterialPageRoute(
                                            builder: (_) => MatchHudScreen(
                                              gameId: g.gameId,
                                              profile: widget.profile,
                                            ),
                                          ),
                                        ),
                                        child: TacticalSurface(
                                          leftAccentColor: accent,
                                          borderColor:
                                              accent.withValues(alpha: 0.45),
                                          backgroundColor: outcome == 'win'
                                              ? TacticalColors.mint
                                                  .withValues(alpha: 0.08)
                                              : outcome == 'loss'
                                                  ? TacticalColors.crimson
                                                      .withValues(alpha: 0.08)
                                                  : null,
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Row(
                                                mainAxisAlignment:
                                                    MainAxisAlignment
                                                        .spaceBetween,
                                                children: [
                                                  Row(
                                                    children: [
                                                      HudTag(
                                                        label: badgeLabel,
                                                        color: accent,
                                                        filled:
                                                            outcome == 'win' ||
                                                                outcome ==
                                                                    'loss',
                                                      ),
                                                      const SizedBox(width: 6),
                                                      HudTag(
                                                        label: getTcgConfig(
                                                                g.tcg)
                                                            .shortName,
                                                        color:
                                                            TacticalColors.gold,
                                                      ),
                                                    ],
                                                  ),
                                                  Text(
                                                    formatSeconds(
                                                        g.durationSec ?? 0),
                                                    style: TacticalTypography
                                                        .mono(),
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 6),
                                              Text(
                                                g.name.toUpperCase(),
                                                style:
                                                    TacticalTypography.display(
                                                  size: 22,
                                                ),
                                              ),
                                              Text(
                                                '${g.p1Name} (${g.p1Score}) vs ${g.p2Name} (${g.p2Score}) · ${g.cardCount} cartas',
                                                style: TacticalTypography.body(
                                                  size: 12,
                                                  color: TacticalColors.steel,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    );
                                  },
                                ),
                          ],
                        ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _TabBtn extends StatelessWidget {
  const _TabBtn({
    required this.label,
    required this.icon,
    required this.active,
    required this.onTap,
    this.activeColor = TacticalColors.crimson,
    this.activeTextColor = TacticalColors.bone,
  });

  final String label;
  final IconData icon;
  final bool active;
  final VoidCallback onTap;
  final Color activeColor;
  final Color activeTextColor;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: ShapeDecoration(
            color: active ? activeColor : TacticalColors.slate,
            shape: active
                ? TacticalShapes.chamfer(7)
                : const RoundedRectangleBorder(
                    side: BorderSide(color: TacticalColors.hairline),
                  ),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                icon,
                size: 13,
                color: active ? activeTextColor : TacticalColors.steel,
              ),
              const SizedBox(width: 4),
              Text(
                label,
                style: TacticalTypography.hud(
                  size: 10,
                  color: active ? activeTextColor : TacticalColors.steel,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
