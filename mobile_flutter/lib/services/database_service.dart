import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_database/firebase_database.dart';
import '../models/tcg_models.dart';
import 'device_service.dart';
import 'gemini_ai_service.dart';
import 'ygoprodeck_service.dart';

class DatabaseService {
  static const String publicAppUrl = 'https://trackingtcgcards.web.app';

  static DatabaseReference get _root => FirebaseDatabase.instance.ref();

  static String buildJoinRoomUrl(String roomCode) =>
      '$publicAppUrl/?join=${Uri.encodeComponent(roomCode.toUpperCase())}';

  static String buildPairAssistantUrl(String gameId, String token) =>
      '$publicAppUrl/?pair=${Uri.encodeComponent(gameId)}&token=${Uri.encodeComponent(token)}';

  static ({String type, String? roomCode, String? gameId, String? token})?
      parseQrPayload(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;

    final uri = Uri.tryParse(trimmed);
    if (uri != null && uri.hasScheme) {
      final pairGame = uri.queryParameters['pair'];
      final pairToken = uri.queryParameters['token'];
      if (pairGame != null &&
          pairGame.isNotEmpty &&
          pairToken != null &&
          pairToken.isNotEmpty) {
        return (type: 'pair', roomCode: null, gameId: pairGame, token: pairToken);
      }
      final join = uri.queryParameters['join'];
      if (join != null && join.trim().isNotEmpty) {
        return (
          type: 'join',
          roomCode: join.trim().toUpperCase(),
          gameId: null,
          token: null
        );
      }
    }

    final code = trimmed.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');
    if (code.length == 6) {
      return (type: 'join', roomCode: code, gameId: null, token: null);
    }
    return null;
  }

  static Future<UserProfile> syncUserProfile(User user) async {
    final userRef = _root.child('users/${user.uid}');
    final snap = await userRef.get();
    final now = DateTime.now().millisecondsSinceEpoch;
    final email = user.email ?? '';
    final displayName =
        (user.displayName != null && user.displayName!.trim().isNotEmpty)
            ? user.displayName!.trim()
            : email.split('@').first;

    if (snap.exists && snap.value != null) {
      final existing = UserProfile.fromMap(asStringMap(snap.value));
      final updated = UserProfile(
        uid: user.uid,
        displayName: displayName,
        email: email,
        emailLower: email.toLowerCase(),
        photoURL: user.photoURL ?? existing.photoURL,
        friendCode: existing.friendCode.isNotEmpty
            ? existing.friendCode
            : DeviceService.generateFriendCode(user.uid),
        createdAt: existing.createdAt > 0 ? existing.createdAt : now,
        lastSeenAt: now,
      );
      await userRef.update(updated.toMap());
      return updated;
    }

    final profile = UserProfile(
      uid: user.uid,
      displayName: displayName,
      email: email,
      emailLower: email.toLowerCase(),
      photoURL: user.photoURL,
      friendCode: DeviceService.generateFriendCode(user.uid),
      createdAt: now,
      lastSeenAt: now,
    );
    await userRef.set(profile.toMap());
    return profile;
  }

  // ===== FRIENDS =====

  static Stream<List<FriendRecord>> watchFriends(String uid) {
    return _root.child('friends/$uid').onValue.map((ev) {
      if (!ev.snapshot.exists || ev.snapshot.value == null) return const [];
      final raw = asStringMap(ev.snapshot.value);
      final list = raw.values
          .map((v) => FriendRecord.fromMap(asStringMap(v)))
          .toList()
        ..sort((a, b) => a.displayName.compareTo(b.displayName));
      return list;
    });
  }

  static Stream<List<FriendRequestModel>> watchFriendRequests(String uid) {
    return _root.child('friendRequests/$uid').onValue.map((ev) {
      if (!ev.snapshot.exists || ev.snapshot.value == null) return const [];
      final raw = asStringMap(ev.snapshot.value);
      final list = raw.values
          .map((v) => FriendRequestModel.fromMap(asStringMap(v)))
          .toList()
        ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
      return list;
    });
  }

  static Stream<List<RoomInviteModel>> watchRoomInvites(String uid) {
    return _root.child('roomInvites/$uid').onValue.map((ev) {
      if (!ev.snapshot.exists || ev.snapshot.value == null) return const [];
      final raw = asStringMap(ev.snapshot.value);
      final list = raw.values
          .map((v) => RoomInviteModel.fromMap(asStringMap(v)))
          .toList()
        ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
      return list;
    });
  }

  static Future<UserProfile?> findUserByEmailOrCode(String rawInput) async {
    final trimmed = rawInput.trim();
    if (trimmed.isEmpty) return null;

    final Query q = trimmed.contains('@')
        ? _root
            .child('users')
            .orderByChild('emailLower')
            .equalTo(trimmed.toLowerCase())
        : _root.child('users').orderByChild('friendCode').equalTo(
              trimmed.toUpperCase().startsWith('TCG-')
                  ? trimmed.toUpperCase()
                  : 'TCG-${trimmed.toUpperCase()}',
            );

    final snap = await q.get();
    if (!snap.exists || snap.value == null) return null;
    final map = asStringMap(snap.value);
    if (map.isEmpty) return null;
    return UserProfile.fromMap(asStringMap(map.values.first));
  }

  static Future<void> sendFriendRequest(
    UserProfile me,
    UserProfile target,
  ) async {
    if (me.uid == target.uid) {
      throw Exception('No podés agregarte a vos mismo.');
    }
    final existing =
        await _root.child('friends/${me.uid}/${target.uid}').get();
    if (existing.exists) {
      throw Exception('${target.displayName} ya está en tus amigos.');
    }
    await _root.child('friendRequests/${target.uid}/${me.uid}').set({
      'fromUid': me.uid,
      'fromName': me.displayName,
      'fromEmail': me.email,
      'fromPhoto': me.photoURL,
      'createdAt': DateTime.now().millisecondsSinceEpoch,
    });
  }

  static Future<void> acceptFriendRequest(
    UserProfile me,
    FriendRequestModel req,
  ) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    await Future.wait([
      _root.child('friends/${me.uid}/${req.fromUid}').set({
        'uid': req.fromUid,
        'displayName': req.fromName,
        'email': req.fromEmail,
        'photoURL': req.fromPhoto,
        'addedAt': now,
      }),
      _root.child('friends/${req.fromUid}/${me.uid}').set({
        'uid': me.uid,
        'displayName': me.displayName,
        'email': me.email,
        'photoURL': me.photoURL,
        'addedAt': now,
      }),
      _root.child('friendRequests/${me.uid}/${req.fromUid}').remove(),
    ]);
  }

  static Future<void> rejectFriendRequest(String myUid, String fromUid) =>
      _root.child('friendRequests/$myUid/$fromUid').remove();

  static Future<void> dismissRoomInvite(String myUid, String gameId) =>
      _root.child('roomInvites/$myUid/$gameId').remove();

  // ===== GAMES / ROOMS =====

  /// Escalabilidad futura para jugadores con cientos de partidas:
  /// - `null` carga TODAS las partidas del jugador ordenadas por `createdAt`.
  /// - A futuro basta fijarlo (ej. `50`) y paginar con `endBefore(oldestCreatedAt)`.
  static const int? userGamesDefaultLimit = null;

  static Query _buildUserGamesQuery(String uid, {int? limit}) {
    final base = _root.child('userGames/$uid').orderByChild('createdAt');
    if (limit != null && limit > 0) {
      return base.limitToLast(limit);
    }
    return base;
  }

  static Stream<List<UserGameSummary>> watchUserGames(
    String uid, {
    int? limit = userGamesDefaultLimit,
  }) {
    return _buildUserGamesQuery(uid, limit: limit).onValue.map((ev) {
      if (!ev.snapshot.exists || ev.snapshot.value == null) return const [];
      final raw = asStringMap(ev.snapshot.value);
      final list = raw.values
          .map((v) => UserGameSummary.fromMap(asStringMap(v)))
          .toList()
        ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
      return list;
    });
  }

  static Future<List<UserGameSummary>> fetchUserGamesOnce(
    String uid, {
    int? limit = userGamesDefaultLimit,
  }) async {
    final snap = await _buildUserGamesQuery(uid, limit: limit).get();
    if (!snap.exists || snap.value == null) return const [];
    final raw = asStringMap(snap.value);
    return raw.values
        .map((v) => UserGameSummary.fromMap(asStringMap(v)))
        .toList()
      ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
  }

  static Future<List<FriendRecord>> fetchFriendsOnce(String uid) async {
    final snap = await _root.child('friends/$uid').get();
    if (!snap.exists || snap.value == null) return const [];
    final raw = asStringMap(snap.value);
    return raw.values
        .map((v) => FriendRecord.fromMap(asStringMap(v)))
        .toList()
      ..sort((a, b) => a.displayName.compareTo(b.displayName));
  }

  static Future<UserStats?> fetchUserStatsOnce(String uid) async {
    final snap = await _root.child('userStats/$uid').get();
    if (!snap.exists || snap.value == null) return null;
    return UserStats.fromMap(asStringMap(snap.value));
  }

  static Future<GameRoom?> fetchGameRoomOnce(String gameId) async {
    final snap = await _root.child('games/$gameId').get();
    if (!snap.exists || snap.value == null) return null;
    return GameRoom.fromMap(asStringMap(snap.value));
  }

  static Stream<GameRoom?> watchGameRoom(String gameId) {
    return _root.child('games/$gameId').onValue.map((ev) {
      if (!ev.snapshot.exists || ev.snapshot.value == null) return null;
      return GameRoom.fromMap(asStringMap(ev.snapshot.value));
    });
  }

  static Stream<UserStats?> watchUserStats(String uid) {
    return _root.child('userStats/$uid').onValue.map((ev) {
      if (!ev.snapshot.exists || ev.snapshot.value == null) return null;
      return UserStats.fromMap(asStringMap(ev.snapshot.value));
    });
  }

  static String _computeMyResult(GameRoom room, String viewerUid) {
    if (room.status != 'finished') return 'neutral';
    if (room.winner == 'draw') return 'draw';
    if (room.winner == 'p1') {
      if (room.p1.uid == viewerUid) return 'win';
      if (room.p2?.uid == viewerUid) return 'loss';
    }
    if (room.winner == 'p2') {
      if (room.p2?.uid == viewerUid) return 'win';
      if (room.p1.uid == viewerUid) return 'loss';
    }
    return 'neutral';
  }

  static Map<String, dynamic> _buildSummary(
    GameRoom room,
    String role,
    String viewerUid,
  ) {
    final cardCount = room.events.where((e) => e.kind == 'card').length;
    return {
      'gameId': room.id,
      'roomCode': room.roomCode,
      'name': room.name,
      'tcg': room.tcg,
      'status': room.status,
      'role': role,
      'p1Uid': room.p1.uid,
      if (room.p2 != null) 'p2Uid': room.p2!.uid,
      'p1Name': room.p1.displayName,
      'p2Name': room.p2?.displayName ?? 'Práctica Solo',
      'p1Score': room.p1.score,
      'p2Score': room.p2?.score ?? room.initialScore,
      if (room.winner != null) 'winner': room.winner,
      'myResult': _computeMyResult(room, viewerUid),
      if (room.endReason != null) 'endReason': room.endReason,
      'cardCount': cardCount,
      if (room.durationSec != null) 'durationSec': room.durationSec,
      'createdAt': room.createdAt,
      if (room.endedAt != null) 'endedAt': room.endedAt,
    };
  }

  static Future<void> _syncSummaries(GameRoom room) async {
    final futures = <Future<void>>[
      _root
          .child('userGames/${room.p1.uid}/${room.id}')
          .set(_buildSummary(room, 'host', room.p1.uid)),
    ];
    if (room.p2 != null && room.p2!.uid != room.p1.uid) {
      futures.add(
        _root
            .child('userGames/${room.p2!.uid}/${room.id}')
            .set(_buildSummary(room, 'player', room.p2!.uid)),
      );
    }
    if (room.assistant != null &&
        room.assistant!.uid != room.p1.uid &&
        room.assistant!.uid != room.p2?.uid) {
      futures.add(
        _root
            .child('userGames/${room.assistant!.uid}/${room.id}')
            .set(_buildSummary(room, 'assistant', room.assistant!.uid)),
      );
    }
    await Future.wait(futures);
  }

  static Future<void> _updatePlayerStatsAfterMatch(
    GameRoom room,
    String playerUid,
    String slot,
  ) async {
    final statsRef = _root.child('userStats/$playerUid');
    final snap = await statsRef.get();
    final prev = (snap.exists && snap.value != null)
        ? UserStats.fromMap(asStringMap(snap.value))
        : UserStats(
            uid: playerUid,
            totalGames: 0,
            wins: 0,
            losses: 0,
            draws: 0,
            currentStreak: 0,
            bestStreak: 0,
            totalDurationSec: 0,
            winDurationSecSum: 0,
            totalTurns: 0,
            totalCardsPlayed: 0,
            biggestHit: 0,
            cardUsage: const {},
            countedGames: const {},
            updatedAt: DateTime.now().millisecondsSinceEpoch,
          );

    if (prev.countedGames[room.id] == true) return;

    final myResult = _computeMyResult(room, playerUid);
    final durationSec = room.durationSec ?? 0;
    final turns = room.turnState.turnNumber == 0 ? 1 : room.turnState.turnNumber;
    final isSolo = room.p2 == null;

    final myCards = room.events
        .where((e) =>
            e.kind == 'card' &&
            e.card != null &&
            (isSolo || e.playedBySlot == slot))
        .toList();

    final oppSlot = slot == 'p1' ? 'p2' : 'p1';
    var maxHit = prev.biggestHit;
    for (final ev in room.events) {
      if (ev.kind == 'score' && (ev.delta ?? 0) < 0) {
        if (isSolo || ev.slot == oppSlot) {
          final absHit = (ev.delta ?? 0).abs();
          if (absHit > maxHit) maxHit = absHit;
        }
      }
    }

    final usage = Map<String, Map<String, dynamic>>.fromEntries(
      prev.cardUsage.entries.map((e) => MapEntry(e.key, e.value.toMap())),
    );
    for (final ev in myCards) {
      final c = ev.card!;
      final prevCount =
          usage[c.passcode] != null ? asInt(usage[c.passcode]!['count']) : 0;
      usage[c.passcode] = CardUsageStat(
        passcode: c.passcode,
        nameEs: c.nameEs,
        nameEn: c.nameEn,
        type: c.type,
        imageUrl: c.imageUrl,
        officialUrl: c.officialUrl,
        atk: c.atk,
        def: c.def,
        count: prevCount + 1,
        lastPlayedAt: ev.timestamp,
      ).toMap();
    }

    var nextStreak = prev.currentStreak;
    if (myResult == 'win') {
      nextStreak += 1;
    } else if (myResult == 'loss') {
      nextStreak = 0;
    }

    final counted = Map<String, bool>.from(prev.countedGames);
    counted[room.id] = true;

    await statsRef.set({
      'uid': playerUid,
      'totalGames': prev.totalGames + 1,
      'wins': prev.wins + (myResult == 'win' ? 1 : 0),
      'losses': prev.losses + (myResult == 'loss' ? 1 : 0),
      'draws': prev.draws + (myResult == 'draw' ? 1 : 0),
      'currentStreak': nextStreak,
      'bestStreak': nextStreak > prev.bestStreak ? nextStreak : prev.bestStreak,
      'totalDurationSec': prev.totalDurationSec + durationSec,
      'winDurationSecSum':
          prev.winDurationSecSum + (myResult == 'win' ? durationSec : 0),
      'totalTurns': prev.totalTurns + turns,
      'totalCardsPlayed': prev.totalCardsPlayed + myCards.length,
      'biggestHit': maxHit,
      'cardUsage': usage,
      'countedGames': counted,
      'updatedAt': DateTime.now().millisecondsSinceEpoch,
    });
  }

  static Future<String> createGameRoom({
    required UserProfile host,
    required String name,
    required String tcg,
    required int initialScore,
    List<String> invitedFriendUids = const [],
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final gameRef = _root.child('games').push();
    final gameId = gameRef.key!;
    final roomCode = DeviceService.randomCode(6);
    final pairingToken = DeviceService.randomCode(10);
    final cleanName = name.trim().isEmpty ? 'Sala $roomCode' : name.trim();

    final initEvRef = gameRef.child('events').push();
    final initEvId = initEvRef.key!;

    final data = {
      'id': gameId,
      'roomCode': roomCode,
      'name': cleanName,
      'tcg': tcg,
      'initialScore': initialScore,
      'status': 'lobby',
      'hostUid': host.uid,
      'createdAt': now,
      'pairingToken': pairingToken,
      'players': {
        'p1': {
          'uid': host.uid,
          'displayName': host.displayName,
          'email': host.email,
          'photoURL': host.photoURL,
          'score': initialScore,
          'timeMs': 0,
          'joinedAt': now,
        },
      },
      'turnState': {
        'turnNumber': 0,
        'phase': 'M1',
      },
      'events': {
        initEvId: {
          'id': initEvId,
          'kind': 'system',
          'timestamp': now,
          'matchElapsedSec': 0,
          'turnNumber': 0,
          'text': 'Sala "$cleanName" creada por ${host.displayName} ($initialScore pts iniciales).',
        },
      },
    };

    await Future.wait([
      gameRef.set(data),
      _root.child('roomCodes/$roomCode').set({
        'gameId': gameId,
        'hostUid': host.uid,
        'initialScore': initialScore,
        'createdAt': now,
      }),
      _root.child('userGames/${host.uid}/$gameId').set({
        'gameId': gameId,
        'roomCode': roomCode,
        'name': cleanName,
        'tcg': tcg,
        'status': 'lobby',
        'role': 'host',
        'p1Name': host.displayName,
        'p2Name': 'Esperando rival',
        'p1Score': initialScore,
        'p2Score': initialScore,
        'cardCount': 0,
        'createdAt': now,
      }),
    ]);

    for (final fUid in invitedFriendUids) {
      await _root.child('roomInvites/$fUid/$gameId').set({
        'gameId': gameId,
        'roomCode': roomCode,
        'roomName': cleanName,
        'tcg': tcg,
        'fromUid': host.uid,
        'fromName': host.displayName,
        'fromPhoto': host.photoURL,
        'createdAt': now,
      });
    }

    return gameId;
  }

  static Future<({String gameId, String roomCode, int? initialScore})?>
      findRoomByCode(String rawCode) async {
    final code = rawCode.trim().toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');
    if (code.isEmpty) return null;
    final snap = await _root.child('roomCodes/$code').get();
    if (!snap.exists || snap.value == null) return null;
    final map = asStringMap(snap.value);
    final gid = map['gameId']?.toString();
    if (gid == null || gid.isEmpty) return null;
    return (
      gameId: gid,
      roomCode: code,
      initialScore: map['initialScore'] != null ? asInt(map['initialScore']) : null,
    );
  }

  static Future<String?> findGameIdByCode(String rawCode) async {
    final info = await findRoomByCode(rawCode);
    return info?.gameId;
  }

  static Future<GameRoom> joinRoomAsPlayer(
    String gameId,
    UserProfile user, {
    String? roomCode,
    int? initialScoreHint,
  }) async {
    final cleanCode =
        roomCode?.trim().toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');

    // Try reading first: succeeds if already participant (p1/p2/assistant) or invited
    GameRoom? existingRoom;
    try {
      final snap = await _root.child('games/$gameId').get();
      if (!snap.exists || snap.value == null) {
        throw Exception('La sala no existe o fue eliminada.');
      }
      existingRoom = GameRoom.fromMap(asStringMap(snap.value));
    } catch (e) {
      if (e.toString().contains('no existe')) rethrow;
      existingRoom = null;
    }

    if (existingRoom != null) {
      if (existingRoom.p1.uid == user.uid || existingRoom.p2?.uid == user.uid) {
        await _root.child('roomInvites/${user.uid}/$gameId').remove().catchError((_) {});
        return existingRoom;
      }
      if (existingRoom.p2 != null) {
        if (existingRoom.status == 'finished') return existingRoom;
        throw Exception(
          'La sala ya tiene 2 jugadores. Usá el QR de Asistente para vincular este Android como cámara.',
        );
      }
    } else if (cleanCode == null || cleanCode.isEmpty) {
      throw Exception('No tenés permiso para acceder a esta sala privada.');
    }

    final now = DateTime.now().millisecondsSinceEpoch;
    final initialScoreUsed = existingRoom?.initialScore ?? initialScoreHint ?? 8000;
    final codeToSend = cleanCode?.isNotEmpty == true ? cleanCode : existingRoom?.roomCode;
    final p2Map = <String, Object?>{
      'uid': user.uid,
      'displayName': user.displayName,
      'email': user.email,
      'photoURL': user.photoURL,
      'score': initialScoreUsed,
      'timeMs': 0,
      'joinedAt': now,
      if (codeToSend != null && codeToSend.isNotEmpty) 'joinCode': codeToSend,
    };

    try {
      await _root.child('games/$gameId/players/p2').set(p2Map);
    } catch (_) {
      throw Exception(
        'No se pudo ingresar: la sala ya está completa, finalizó o el código no es válido.',
      );
    }

    await _root.child('roomInvites/${user.uid}/$gameId').remove().catchError((_) {});

    // Now players/p2/uid == auth.uid on server, so reading the private room succeeds
    final afterSnap = await _root.child('games/$gameId').get();
    if (!afterSnap.exists || afterSnap.value == null) {
      throw Exception('La sala no existe o fue eliminada.');
    }
    final room = GameRoom.fromMap(asStringMap(afterSnap.value));

    if (room.initialScore != initialScoreUsed) {
      await _root.child('games/$gameId/players/p2').update({
        'score': room.initialScore,
      });
    }

    final evRef = _root.child('games/$gameId/events').push();
    await evRef.set({
      'id': evRef.key,
      'kind': 'system',
      'timestamp': now,
      'matchElapsedSec': room.startedAt != null
          ? ((now - room.startedAt!) ~/ 1000).clamp(0, 999999)
          : 0,
      'turnNumber': room.turnState.turnNumber,
      'text': '${user.displayName} se unió como Jugador 2.',
    });

    final refreshed = await _root.child('games/$gameId').get();
    final updated = GameRoom.fromMap(asStringMap(refreshed.value));
    await _syncSummaries(updated);
    return updated;
  }

  static Future<GameRoom> pairDeviceAsAssistant({
    required String gameId,
    required UserProfile user,
    String? token,
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final deviceId = await DeviceService.getDeviceId();
    final assistant = AssistantDevice(
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
      deviceId: deviceId,
      deviceName: DeviceService.getDeviceName(),
      platform: DeviceService.getPlatformTag(),
      pairedAt: now,
      lastHeartbeatAt: now,
      status: 'scanning',
    );

    final payload = <String, Object?>{
      ...assistant.toMap(),
      if (token != null && token.isNotEmpty) 'pairedToken': token,
    };

    // Server-side RTDB rules validate hostUid == auth.uid OR pairedToken == pairingToken
    try {
      await _root.child('games/$gameId/assistant').set(payload);
    } catch (_) {
      throw Exception(
        'El QR del Asistente expiró, no es válido o la sala ya fue finalizada. Pedile al Host un QR actualizado.',
      );
    }

    final snap = await _root.child('games/$gameId').get();
    if (!snap.exists || snap.value == null) {
      throw Exception('No se encontró la sala para vincular el Asistente.');
    }
    final room = GameRoom.fromMap(asStringMap(snap.value));

    final evRef = _root.child('games/$gameId/events').push();
    await evRef.set({
      'id': evRef.key,
      'kind': 'system',
      'timestamp': now,
      'matchElapsedSec': room.startedAt != null
          ? ((now - room.startedAt!) ~/ 1000).clamp(0, 999999)
          : 0,
      'turnNumber': room.turnState.turnNumber,
      'text':
          'Asistente nativo vinculado (${assistant.deviceName} · ${user.displayName}).',
    });

    final refreshed = await _root.child('games/$gameId').get();
    final updated = GameRoom.fromMap(asStringMap(refreshed.value));
    await _syncSummaries(updated);
    return updated;
  }

  static Future<void> sendAssistantHeartbeat(String gameId, String status) async {
    try {
      await _root.child('games/$gameId/assistant').update({
        'lastHeartbeatAt': DateTime.now().millisecondsSinceEpoch,
        'status': status,
      });
    } catch (_) {
      // Non-fatal
    }
  }

  static Future<void> claimPlayerTurn(
    GameRoom room,
    String slot, {
    bool allowSoloNext = false,
  }) async {
    if (room.status == 'finished') return;
    final target = slot == 'p1' ? room.p1 : room.p2;
    if (target == null) return;

    final now = DateTime.now().millisecondsSinceEpoch;
    final updates = <String, Object?>{};
    var nextTurn = room.turnState.turnNumber + 1;

    if (room.status == 'lobby') {
      updates['status'] = 'active';
      updates['startedAt'] = now;
      nextTurn = 1;
    } else if (room.turnState.activeSlot == slot && !allowSoloNext) {
      return;
    } else if (room.turnState.activeSlot != null &&
        room.turnState.turnStartedAt != null) {
      final prevSlot = room.turnState.activeSlot!;
      final prevPlayer = prevSlot == 'p1' ? room.p1 : room.p2;
      if (prevPlayer != null) {
        final deltaMs = (now - room.turnState.turnStartedAt!).clamp(0, 86400000);
        updates['players/$prevSlot/timeMs'] = prevPlayer.timeMs + deltaMs;
      }
    }

    updates['turnState/turnNumber'] = nextTurn;
    updates['turnState/activeSlot'] = slot;
    updates['turnState/turnStartedAt'] = now;
    updates['turnState/phase'] = 'M1';

    await _root.child('games/${room.id}').update(updates);

    final startedAt = room.startedAt ?? now;
    final evRef = _root.child('games/${room.id}/events').push();
    await evRef.set({
      'id': evRef.key,
      'kind': 'turn',
      'timestamp': now,
      'matchElapsedSec': ((now - startedAt) ~/ 1000).clamp(0, 999999),
      'turnNumber': nextTurn,
      'turnOwnerSlot': slot,
      'slot': slot,
      'playerName': target.displayName,
    });
  }

  static Future<void> setTurnPhase(String gameId, String phase) =>
      _root.child('games/$gameId/turnState').update({'phase': phase});

  static Future<void> adjustPlayerScore({
    required GameRoom room,
    required String slot,
    required int delta,
    required String changedByUid,
  }) async {
    if (room.status == 'finished' || delta == 0) return;
    final player = slot == 'p1' ? room.p1 : room.p2;
    if (player == null) return;

    final now = DateTime.now().millisecondsSinceEpoch;
    final prevScore = player.score;
    final newScore = (prevScore + delta) < 0 ? 0 : (prevScore + delta);

    final updates = <String, Object?>{
      'players/$slot/score': newScore,
    };
    if (room.status == 'lobby') {
      updates['status'] = 'active';
      updates['startedAt'] = now;
      updates['turnState/turnNumber'] = 1;
      updates['turnState/activeSlot'] = 'p1';
      updates['turnState/turnStartedAt'] = now;
    }

    await _root.child('games/${room.id}').update(updates);

    final startedAt = room.startedAt ?? now;
    final evRef = _root.child('games/${room.id}/events').push();
    await evRef.set({
      'id': evRef.key,
      'kind': 'score',
      'timestamp': now,
      'matchElapsedSec': ((now - startedAt) ~/ 1000).clamp(0, 999999),
      'turnNumber': room.turnState.turnNumber == 0 ? 1 : room.turnState.turnNumber,
      'turnOwnerSlot': room.turnState.activeSlot ?? 'p1',
      'slot': slot,
      'playerName': player.displayName,
      'delta': delta,
      'previousScore': prevScore,
      'newScore': newScore,
      'changedByUid': changedByUid,
    });

    // AUTO-FINISH when a player's score reaches 0
    if (newScore == 0) {
      final refreshed = await _root.child('games/${room.id}').get();
      if (refreshed.exists && refreshed.value != null) {
        final latestRoom = GameRoom.fromMap(asStringMap(refreshed.value));
        final String? autoWinner =
            slot == 'p1' ? (latestRoom.p2 != null ? 'p2' : null) : 'p1';
        await finishGameRoom(
          room: latestRoom,
          endedByUid: changedByUid,
          endedByRole: 'system',
          winner: autoWinner,
          endReason: autoWinner != null
              ? 'LP de ${player.displayName} llegó a 0 — Victoria automática'
              : 'LP llegó a 0 (Práctica solo)',
        );
      }
    }
  }

  static Future<void> abandonAndSurrenderMatch(
    GameRoom room,
    UserProfile user,
  ) async {
    if (room.status == 'finished') return;
    final isP1 = room.p1.uid == user.uid;
    final isP2 = room.p2?.uid == user.uid;
    final String? winner = isP1
        ? (room.p2 != null ? 'p2' : null)
        : (isP2 ? 'p1' : null);

    await finishGameRoom(
      room: room,
      endedByUid: user.uid,
      endedByRole: isP1 ? 'host' : 'player',
      winner: winner,
      endReason: winner != null
          ? 'Abandono / Rendición de ${user.displayName}'
          : 'Práctica solo finalizada',
    );
  }

  static Future<String> logCardPlay({
    required GameRoom room,
    required CardData card,
    required String source,
    String confidence = 'high',
    String? explicitSlot,
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    var startedAt = room.startedAt;
    var turnNum = room.turnState.turnNumber;
    var activeSlot = room.turnState.activeSlot;

    if (room.status == 'lobby') {
      startedAt = now;
      turnNum = 1;
      activeSlot = 'p1';
      await _root.child('games/${room.id}').update({
        'status': 'active',
        'startedAt': now,
        'turnState/turnNumber': 1,
        'turnState/activeSlot': 'p1',
        'turnState/turnStartedAt': now,
      });
    }

    final cachedSummary = (card.aiSummaryEs != null && card.aiSummaryEs!.trim().isNotEmpty)
        ? card.aiSummaryEs!.trim()
        : await YgoProDeckService.getCachedCardSummary(card.passcode);

    final playedBy = explicitSlot ?? activeSlot ?? 'unknown';
    final evRef = _root.child('games/${room.id}/events').push();
    final eventId = evRef.key!;

    await evRef.set({
      'id': eventId,
      'kind': 'card',
      'timestamp': now,
      'matchElapsedSec': startedAt != null
          ? ((now - startedAt) ~/ 1000).clamp(0, 999999)
          : 0,
      'turnNumber': turnNum == 0 ? 1 : turnNum,
      if (activeSlot != null) 'turnOwnerSlot': activeSlot,
      'playedBySlot': playedBy,
      'source': source,
      'card': card.toMap(),
      'aiStatus': cachedSummary != null ? 'ready' : 'pending',
      'aiExplanationEs': cachedSummary ?? '',
      'confidence': confidence,
      'corrected': false,
    });

    // Only call Gemini ONCE per unique card globally — then cache forever in cardCache!
    if (cachedSummary == null) {
      () async {
        try {
          final summary = await GeminiAiService.explainCardBaseSummary(card);
          await YgoProDeckService.saveCachedCardSummary(card, summary);
          await _root.child('games/${room.id}/events/$eventId').update({
            'aiExplanationEs': summary,
            'aiStatus': 'ready',
            'aiRetryRequestedAt': null,
          });
        } catch (e) {
          await _root.child('games/${room.id}/events/$eventId').update({
            'aiExplanationEs':
                'No se pudo generar análisis automático ($e). Podés tocar REINTENTAR o consultar al Juez IA.',
            'aiStatus': 'error',
          });
        }
      }();
    }

    return eventId;
  }

  static Future<void> updateCardPlayedBy(
    String gameId,
    String eventId,
    String slot,
  ) =>
      _root.child('games/$gameId/events/$eventId').update({'playedBySlot': slot});

  static final Set<String> _inFlightAiRelayIds = {};

  static Future<void> retryCardExplanation(
    GameRoom room,
    MatchEvent event,
  ) async {
    final card = event.card;
    if (card == null) return;

    // 1. Check shared cardCache first (0 Gemini calls!)
    final cached = await YgoProDeckService.getCachedCardSummary(card.passcode);
    if (cached != null) {
      await _root.child('games/${room.id}/events/${event.id}').update({
        'aiExplanationEs': cached,
        'aiStatus': 'ready',
        'aiRetryRequestedAt': null,
      });
      return;
    }

    await _root.child('games/${room.id}/events/${event.id}').update({
      'aiStatus': 'pending',
      'aiExplanationEs': '',
      'aiRetryRequestedAt': null,
    });
    try {
      final summary = await GeminiAiService.explainCardBaseSummary(card);
      await YgoProDeckService.saveCachedCardSummary(card, summary);
      await _root.child('games/${room.id}/events/${event.id}').update({
        'aiExplanationEs': summary,
        'aiStatus': 'ready',
        'aiRetryRequestedAt': null,
      });
    } catch (e) {
      await _root.child('games/${room.id}/events/${event.id}').update({
        'aiExplanationEs':
            'No se pudo generar análisis automático ($e). Podés consultar al Juez IA.',
        'aiStatus': 'error',
      });
    }
  }

  /// On-demand contextual AI analysis (called ONLY when a player explicitly taps the button)
  static Future<void> analyzeCardInMatchContext(
    GameRoom room,
    MatchEvent event,
  ) async {
    final card = event.card;
    if (card == null) return;
    await _root.child('games/${room.id}/events/${event.id}').update({
      'aiContextStatus': 'pending',
    });
    try {
      final analysis =
          await GeminiAiService.explainCardInMatchContext(card, room);
      await _root.child('games/${room.id}/events/${event.id}').update({
        'aiContextEs': analysis,
        'aiContextStatus': 'ready',
      });
    } catch (e) {
      await _root.child('games/${room.id}/events/${event.id}').update({
        'aiContextEs': 'No se pudo analizar el contexto del duelo ($e).',
        'aiContextStatus': 'error',
      });
    }
  }

  /// Called by the Android Assistant APK to automatically fulfill any pending/retry card AI
  /// summaries requested from Web clients (e.g. if a browser hit App Check or adblock issues).
  static void fulfillPendingAiFromAssistant(GameRoom room) {
    final now = DateTime.now().millisecondsSinceEpoch;
    for (final ev in room.events) {
      if (ev.kind != 'card' || ev.card == null) continue;
      final needsHelp = (ev.aiRetryRequestedAt != null && ev.aiStatus != 'ready') ||
          (ev.aiStatus == 'pending' && now - ev.timestamp > 4500);
      if (!needsHelp) continue;
      final key = '${room.id}:${ev.id}:${ev.aiRetryRequestedAt ?? 0}';
      if (_inFlightAiRelayIds.contains(key)) continue;
      _inFlightAiRelayIds.add(key);
      retryCardExplanation(room, ev).whenComplete(() {
        Future.delayed(const Duration(seconds: 6), () {
          _inFlightAiRelayIds.remove(key);
        });
      });
    }
  }

  static Future<void> deleteMatchEvent(String gameId, String eventId) =>
      _root.child('games/$gameId/events/$eventId').remove();

  static Future<void> askJudgeOnEvent({
    required GameRoom room,
    required MatchEvent event,
    required UserProfile user,
    required String question,
  }) async {
    final trimmed = question.trim();
    if (trimmed.isEmpty) return;

    final baseRef =
        _root.child('games/${room.id}/events/${event.id}/judgeMessages');
    final uRef = baseRef.push();
    await uRef.set({
      'id': uRef.key,
      'role': 'user',
      'authorUid': user.uid,
      'authorName': user.displayName,
      'text': trimmed,
      'timestamp': DateTime.now().millisecondsSinceEpoch,
    });

    final answer = await GeminiAiService.askJudgeQuestion(
      room: room,
      targetEvent: event,
      question: trimmed,
    );

    final jRef = baseRef.push();
    await jRef.set({
      'id': jRef.key,
      'role': 'judge',
      'text': answer,
      'timestamp': DateTime.now().millisecondsSinceEpoch,
    });
  }

  static Future<void> finishGameRoom({
    required GameRoom room,
    required String endedByUid,
    required String endedByRole,
    String? winner,
    required String endReason,
  }) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final durationSec = room.startedAt != null
        ? ((now - room.startedAt!) ~/ 1000).clamp(0, 999999)
        : 0;

    final updates = <String, Object?>{
      'status': 'finished',
      'endedAt': now,
      'durationSec': durationSec,
      'winner': winner,
      'endReason': endReason,
      'endedByUid': endedByUid,
      'endedByRole': endedByRole,
      'turnState/turnStartedAt': null,
    };

    if (room.turnState.activeSlot != null &&
        room.turnState.turnStartedAt != null) {
      final prevSlot = room.turnState.activeSlot!;
      final prevPlayer = prevSlot == 'p1' ? room.p1 : room.p2;
      if (prevPlayer != null) {
        final deltaMs =
            (now - room.turnState.turnStartedAt!).clamp(0, 86400000);
        updates['players/$prevSlot/timeMs'] = prevPlayer.timeMs + deltaMs;
      }
    }

    await _root.child('games/${room.id}').update(updates);

    final evRef = _root.child('games/${room.id}/events').push();
    await evRef.set({
      'id': evRef.key,
      'kind': 'system',
      'timestamp': now,
      'matchElapsedSec': durationSec,
      'turnNumber': room.turnState.turnNumber == 0 ? 1 : room.turnState.turnNumber,
      'text':
          'Sala finalizada por ${endedByRole == 'assistant' ? 'Asistente' : 'Host'} ($endReason).',
    });

    final refreshed = await _root.child('games/${room.id}').get();
    if (refreshed.exists && refreshed.value != null) {
      final finished = GameRoom.fromMap(asStringMap(refreshed.value));
      await _syncSummaries(finished);
      // Strict privacy: each authenticated user updates ONLY their own userStats/$uid.
      final myUid = FirebaseAuth.instance.currentUser?.uid;
      try {
        if (myUid == finished.p1.uid) {
          await _updatePlayerStatsAfterMatch(finished, myUid!, 'p1');
        } else if (myUid != null && myUid == finished.p2?.uid) {
          await _updatePlayerStatsAfterMatch(finished, myUid, 'p2');
        }
      } catch (_) {
        // Non-fatal
      }
    }
  }

  static Future<void> syncMyPendingStats(
    String myUid,
    List<UserGameSummary> games,
  ) async {
    try {
      final currentStats = await fetchUserStatsOnce(myUid);
      final uncounted = games
          .where((g) =>
              g.status == 'finished' &&
              (g.role == 'host' || g.role == 'player') &&
              currentStats?.countedGames[g.gameId] != true)
          .take(10)
          .toList();
      for (final summary in uncounted) {
        try {
          final room = await fetchGameRoomOnce(summary.gameId);
          if (room == null || room.status != 'finished') continue;
          final slot = room.p1.uid == myUid
              ? 'p1'
              : room.p2?.uid == myUid
                  ? 'p2'
                  : null;
          if (slot != null) {
            await _updatePlayerStatsAfterMatch(room, myUid, slot);
          }
        } catch (_) {
          // Skip inaccessible match
        }
      }
    } catch (_) {
      // Non-fatal
    }
  }
}
