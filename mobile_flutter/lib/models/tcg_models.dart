class TcgUniverse {
  const TcgUniverse({
    required this.id,
    required this.name,
    required this.shortName,
    required this.scoreLabel,
    required this.defaultInitialScore,
    required this.scorePresets,
    required this.available,
    required this.description,
    required this.phases,
  });

  final String id;
  final String name;
  final String shortName;
  final String scoreLabel;
  final int defaultInitialScore;
  final List<int> scorePresets;
  final bool available;
  final String description;
  final List<String> phases;
}

const List<TcgUniverse> kTcgUniverses = [
  TcgUniverse(
    id: 'yugioh',
    name: 'Yu-Gi-Oh!',
    shortName: 'YGO',
    scoreLabel: 'LP',
    defaultInitialScore: 8000,
    scorePresets: [100, 500, 1000, 1500, 2000],
    available: true,
    description: 'Base oficial YGOPRODeck + Juez IA experto en PSCT y Cadenas.',
    phases: ['DP', 'SP', 'M1', 'BP', 'M2', 'EP'],
  ),
  TcgUniverse(
    id: 'pokemon',
    name: 'Pokémon TCG',
    shortName: 'PKM',
    scoreLabel: 'Premios',
    defaultInitialScore: 6,
    scorePresets: [1, 2, 3],
    available: false,
    description: 'Escaneo de Pokémon, Entrenadores y cartas de premio.',
    phases: ['DP', 'M1', 'BP', 'EP'],
  ),
  TcgUniverse(
    id: 'magic',
    name: 'Magic: The Gathering',
    shortName: 'MTG',
    scoreLabel: 'Vida',
    defaultInitialScore: 20,
    scorePresets: [1, 2, 3, 5, 10],
    available: false,
    description: 'Scryfall, pila de hechizos y Commander (40 vidas).',
    phases: ['DP', 'M1', 'BP', 'M2', 'EP'],
  ),
  TcgUniverse(
    id: 'onepiece',
    name: 'One Piece TCG',
    shortName: 'OP',
    scoreLabel: 'Vidas',
    defaultInitialScore: 5,
    scorePresets: [1, 2],
    available: false,
    description: 'Control de DON!!, Líderes y contador de vidas.',
    phases: ['DP', 'M1', 'BP', 'EP'],
  ),
];

TcgUniverse getTcgConfig(String id) {
  return kTcgUniverses.firstWhere(
    (u) => u.id == id,
    orElse: () => kTcgUniverses.first,
  );
}

Map<String, dynamic> asStringMap(dynamic raw) {
  if (raw is Map) {
    return raw.map((k, v) => MapEntry(k.toString(), v));
  }
  return <String, dynamic>{};
}

int asInt(dynamic raw, [int fallback = 0]) {
  if (raw is int) return raw;
  if (raw is num) return raw.toInt();
  if (raw is String) return int.tryParse(raw) ?? fallback;
  return fallback;
}

class UserProfile {
  UserProfile({
    required this.uid,
    required this.displayName,
    required this.email,
    required this.emailLower,
    required this.friendCode,
    required this.createdAt,
    required this.lastSeenAt,
    this.photoURL,
  });

  final String uid;
  final String displayName;
  final String email;
  final String emailLower;
  final String? photoURL;
  final String friendCode;
  final int createdAt;
  final int lastSeenAt;

  factory UserProfile.fromMap(Map<String, dynamic> m) => UserProfile(
        uid: (m['uid'] ?? '').toString(),
        displayName: (m['displayName'] ?? 'Duelista').toString(),
        email: (m['email'] ?? '').toString(),
        emailLower: (m['emailLower'] ?? '').toString(),
        photoURL: m['photoURL']?.toString(),
        friendCode: (m['friendCode'] ?? '').toString(),
        createdAt: asInt(m['createdAt']),
        lastSeenAt: asInt(m['lastSeenAt']),
      );

  Map<String, dynamic> toMap() => {
        'uid': uid,
        'displayName': displayName,
        'email': email,
        'emailLower': emailLower,
        'photoURL': photoURL,
        'friendCode': friendCode,
        'createdAt': createdAt,
        'lastSeenAt': lastSeenAt,
      };
}

class FriendRecord {
  FriendRecord({
    required this.uid,
    required this.displayName,
    required this.email,
    required this.addedAt,
    this.photoURL,
  });

  final String uid;
  final String displayName;
  final String email;
  final String? photoURL;
  final int addedAt;

  factory FriendRecord.fromMap(Map<String, dynamic> m) => FriendRecord(
        uid: (m['uid'] ?? '').toString(),
        displayName: (m['displayName'] ?? 'Amigo').toString(),
        email: (m['email'] ?? '').toString(),
        photoURL: m['photoURL']?.toString(),
        addedAt: asInt(m['addedAt']),
      );
}

class FriendRequestModel {
  FriendRequestModel({
    required this.fromUid,
    required this.fromName,
    required this.fromEmail,
    required this.createdAt,
    this.fromPhoto,
  });

  final String fromUid;
  final String fromName;
  final String fromEmail;
  final String? fromPhoto;
  final int createdAt;

  factory FriendRequestModel.fromMap(Map<String, dynamic> m) =>
      FriendRequestModel(
        fromUid: (m['fromUid'] ?? '').toString(),
        fromName: (m['fromName'] ?? 'Duelista').toString(),
        fromEmail: (m['fromEmail'] ?? '').toString(),
        fromPhoto: m['fromPhoto']?.toString(),
        createdAt: asInt(m['createdAt']),
      );
}

class RoomInviteModel {
  RoomInviteModel({
    required this.gameId,
    required this.roomCode,
    required this.roomName,
    required this.tcg,
    required this.fromUid,
    required this.fromName,
    required this.createdAt,
    this.fromPhoto,
  });

  final String gameId;
  final String roomCode;
  final String roomName;
  final String tcg;
  final String fromUid;
  final String fromName;
  final String? fromPhoto;
  final int createdAt;

  factory RoomInviteModel.fromMap(Map<String, dynamic> m) => RoomInviteModel(
        gameId: (m['gameId'] ?? '').toString(),
        roomCode: (m['roomCode'] ?? '').toString(),
        roomName: (m['roomName'] ?? 'Sala TCG').toString(),
        tcg: (m['tcg'] ?? 'yugioh').toString(),
        fromUid: (m['fromUid'] ?? '').toString(),
        fromName: (m['fromName'] ?? 'Host').toString(),
        fromPhoto: m['fromPhoto']?.toString(),
        createdAt: asInt(m['createdAt']),
      );
}

class GamePlayer {
  GamePlayer({
    required this.uid,
    required this.displayName,
    required this.email,
    required this.score,
    required this.timeMs,
    required this.joinedAt,
    this.photoURL,
  });

  final String uid;
  final String displayName;
  final String email;
  final String? photoURL;
  final int score;
  final int timeMs;
  final int joinedAt;

  factory GamePlayer.fromMap(Map<String, dynamic> m) => GamePlayer(
        uid: (m['uid'] ?? '').toString(),
        displayName: (m['displayName'] ?? 'Jugador').toString(),
        email: (m['email'] ?? '').toString(),
        photoURL: m['photoURL']?.toString(),
        score: asInt(m['score'], 8000),
        timeMs: asInt(m['timeMs']),
        joinedAt: asInt(m['joinedAt']),
      );

  Map<String, dynamic> toMap() => {
        'uid': uid,
        'displayName': displayName,
        'email': email,
        'photoURL': photoURL,
        'score': score,
        'timeMs': timeMs,
        'joinedAt': joinedAt,
      };
}

class AssistantDevice {
  AssistantDevice({
    required this.uid,
    required this.displayName,
    required this.email,
    required this.deviceId,
    required this.deviceName,
    required this.platform,
    required this.pairedAt,
    required this.lastHeartbeatAt,
    required this.status,
  });

  final String uid;
  final String displayName;
  final String email;
  final String deviceId;
  final String deviceName;
  final String platform;
  final int pairedAt;
  final int lastHeartbeatAt;
  final String status;

  factory AssistantDevice.fromMap(Map<String, dynamic> m) => AssistantDevice(
        uid: (m['uid'] ?? '').toString(),
        displayName: (m['displayName'] ?? 'Asistente').toString(),
        email: (m['email'] ?? '').toString(),
        deviceId: (m['deviceId'] ?? '').toString(),
        deviceName: (m['deviceName'] ?? 'Android APK').toString(),
        platform: (m['platform'] ?? 'android').toString(),
        pairedAt: asInt(m['pairedAt']),
        lastHeartbeatAt: asInt(m['lastHeartbeatAt']),
        status: (m['status'] ?? 'ready').toString(),
      );

  Map<String, dynamic> toMap() => {
        'uid': uid,
        'displayName': displayName,
        'email': email,
        'deviceId': deviceId,
        'deviceName': deviceName,
        'platform': platform,
        'pairedAt': pairedAt,
        'lastHeartbeatAt': lastHeartbeatAt,
        'status': status,
      };
}

class TurnState {
  TurnState({
    required this.turnNumber,
    required this.phase,
    this.activeSlot,
    this.turnStartedAt,
  });

  final int turnNumber;
  final String? activeSlot; // 'p1' | 'p2'
  final int? turnStartedAt;
  final String phase;

  factory TurnState.fromMap(Map<String, dynamic> m) => TurnState(
        turnNumber: asInt(m['turnNumber']),
        activeSlot: m['activeSlot']?.toString(),
        turnStartedAt:
            m['turnStartedAt'] != null ? asInt(m['turnStartedAt']) : null,
        phase: (m['phase'] ?? 'M1').toString(),
      );
}

class CardData {
  CardData({
    required this.id,
    required this.passcode,
    required this.tcg,
    required this.nameEn,
    required this.nameEs,
    required this.type,
    required this.descEn,
    required this.descEs,
    required this.imageUrl,
    required this.officialUrl,
    this.imageSmallUrl,
    this.extraUrl,
    this.aiSummaryEs,
    this.atk,
    this.def,
    this.level,
    this.attribute,
    this.race,
    this.archetype,
  });

  final String id;
  final String passcode;
  final String tcg;
  final String nameEn;
  final String nameEs;
  final String type;
  final String descEn;
  final String descEs;
  final int? atk;
  final int? def;
  final int? level;
  final String? attribute;
  final String? race;
  final String? archetype;
  final String imageUrl;
  final String? imageSmallUrl;
  final String officialUrl;
  final String? extraUrl;
  final String? aiSummaryEs;

  /// Canonical display title strictly from YGOPRODeck API (never polluted by voice STT)
  String get officialTitle => nameEn.trim().isNotEmpty ? nameEn : nameEs;

  factory CardData.fromMap(Map<String, dynamic> m) {
    final en = (m['nameEn'] ?? '').toString();
    final es = (m['nameEs'] ?? '').toString();
    return CardData(
      id: (m['id'] ?? m['passcode'] ?? '').toString(),
      passcode: (m['passcode'] ?? m['id'] ?? '').toString(),
      tcg: (m['tcg'] ?? 'yugioh').toString(),
      nameEn: en.isNotEmpty ? en : es,
      nameEs: en.isNotEmpty ? en : es,
      type: (m['type'] ?? 'Card').toString(),
      descEn: (m['descEn'] ?? '').toString(),
      descEs: (m['descEs'] ?? m['descEn'] ?? '').toString(),
      atk: m['atk'] != null ? asInt(m['atk']) : null,
      def: m['def'] != null ? asInt(m['def']) : null,
      level: m['level'] != null ? asInt(m['level']) : null,
      attribute: m['attribute']?.toString(),
      race: m['race']?.toString(),
      archetype: m['archetype']?.toString(),
      imageUrl: (m['imageUrl'] ?? '').toString(),
      imageSmallUrl: m['imageSmallUrl']?.toString(),
      officialUrl: (m['officialUrl'] ?? '').toString(),
      extraUrl: m['extraUrl']?.toString(),
      aiSummaryEs: m['aiSummaryEs']?.toString(),
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'passcode': passcode,
        'tcg': tcg,
        'nameEn': officialTitle,
        'nameEs': officialTitle,
        'type': type,
        'descEn': descEn,
        'descEs': descEs,
        if (atk != null) 'atk': atk,
        if (def != null) 'def': def,
        if (level != null) 'level': level,
        if (attribute != null) 'attribute': attribute,
        if (race != null) 'race': race,
        if (archetype != null) 'archetype': archetype,
        'imageUrl': imageUrl,
        if (imageSmallUrl != null) 'imageSmallUrl': imageSmallUrl,
        'officialUrl': officialUrl,
        if (extraUrl != null) 'extraUrl': extraUrl,
        if (aiSummaryEs != null && aiSummaryEs!.trim().isNotEmpty)
          'aiSummaryEs': aiSummaryEs,
      };
}

class JudgeMessage {
  JudgeMessage({
    required this.id,
    required this.role,
    required this.text,
    required this.timestamp,
    this.authorUid,
    this.authorName,
  });

  final String id;
  final String role; // 'user' | 'judge'
  final String? authorUid;
  final String? authorName;
  final String text;
  final int timestamp;

  factory JudgeMessage.fromMap(Map<String, dynamic> m) => JudgeMessage(
        id: (m['id'] ?? '').toString(),
        role: (m['role'] ?? 'judge').toString(),
        authorUid: m['authorUid']?.toString(),
        authorName: m['authorName']?.toString(),
        text: (m['text'] ?? '').toString(),
        timestamp: asInt(m['timestamp']),
      );
}

class MatchEvent {
  MatchEvent({
    required this.id,
    required this.kind,
    required this.timestamp,
    required this.matchElapsedSec,
    required this.turnNumber,
    this.turnOwnerSlot,
    this.playedBySlot,
    this.source,
    this.card,
    this.aiExplanationEs,
    this.aiStatus,
    this.aiContextEs,
    this.aiContextStatus,
    this.aiRetryRequestedAt,
    this.confidence,
    this.corrected = false,
    this.judgeMessages = const [],
    this.slot,
    this.playerName,
    this.delta,
    this.previousScore,
    this.newScore,
    this.text,
  });

  final String id;
  final String kind; // 'card' | 'score' | 'turn' | 'system'
  final int timestamp;
  final int matchElapsedSec;
  final int turnNumber;
  final String? turnOwnerSlot;
  final String? playedBySlot;
  final String? source;
  final CardData? card;
  final String? aiExplanationEs;
  final String? aiStatus;
  final String? aiContextEs;
  final String? aiContextStatus;
  final int? aiRetryRequestedAt;
  final String? confidence;
  final bool corrected;
  final List<JudgeMessage> judgeMessages;
  final String? slot;
  final String? playerName;
  final int? delta;
  final int? previousScore;
  final int? newScore;
  final String? text;

  factory MatchEvent.fromMap(Map<String, dynamic> m) {
    final jmRaw = asStringMap(m['judgeMessages']);
    final jmList = jmRaw.values
        .map((v) => JudgeMessage.fromMap(asStringMap(v)))
        .toList()
      ..sort((a, b) => a.timestamp.compareTo(b.timestamp));

    return MatchEvent(
      id: (m['id'] ?? '').toString(),
      kind: (m['kind'] ?? 'system').toString(),
      timestamp: asInt(m['timestamp']),
      matchElapsedSec: asInt(m['matchElapsedSec']),
      turnNumber: asInt(m['turnNumber']),
      turnOwnerSlot: m['turnOwnerSlot']?.toString(),
      playedBySlot: m['playedBySlot']?.toString(),
      source: m['source']?.toString(),
      card: m['card'] != null ? CardData.fromMap(asStringMap(m['card'])) : null,
      aiExplanationEs: m['aiExplanationEs']?.toString(),
      aiStatus: m['aiStatus']?.toString(),
      aiContextEs: m['aiContextEs']?.toString(),
      aiContextStatus: m['aiContextStatus']?.toString(),
      aiRetryRequestedAt: m['aiRetryRequestedAt'] != null
          ? asInt(m['aiRetryRequestedAt'])
          : null,
      confidence: m['confidence']?.toString(),
      corrected: m['corrected'] == true,
      judgeMessages: jmList,
      slot: m['slot']?.toString(),
      playerName: m['playerName']?.toString(),
      delta: m['delta'] != null ? asInt(m['delta']) : null,
      previousScore:
          m['previousScore'] != null ? asInt(m['previousScore']) : null,
      newScore: m['newScore'] != null ? asInt(m['newScore']) : null,
      text: m['text']?.toString(),
    );
  }
}

class GameRoom {
  GameRoom({
    required this.id,
    required this.roomCode,
    required this.name,
    required this.tcg,
    required this.initialScore,
    required this.status,
    required this.hostUid,
    required this.createdAt,
    required this.pairingToken,
    required this.p1,
    required this.turnState,
    required this.events,
    this.p2,
    this.assistant,
    this.startedAt,
    this.endedAt,
    this.durationSec,
    this.winner,
    this.endReason,
  });

  final String id;
  final String roomCode;
  final String name;
  final String tcg;
  final int initialScore;
  final String status; // 'lobby' | 'active' | 'finished'
  final String hostUid;
  final int createdAt;
  final int? startedAt;
  final int? endedAt;
  final int? durationSec;
  final String? winner;
  final String? endReason;
  final String pairingToken;
  final GamePlayer p1;
  final GamePlayer? p2;
  final AssistantDevice? assistant;
  final TurnState turnState;
  final List<MatchEvent> events;

  factory GameRoom.fromMap(Map<String, dynamic> m) {
    final players = asStringMap(m['players']);
    final evRaw = asStringMap(m['events']);
    final evList = evRaw.values
        .map((v) => MatchEvent.fromMap(asStringMap(v)))
        .toList()
      ..sort((a, b) => a.timestamp.compareTo(b.timestamp));

    return GameRoom(
      id: (m['id'] ?? '').toString(),
      roomCode: (m['roomCode'] ?? '').toString(),
      name: (m['name'] ?? 'Sala TCG').toString(),
      tcg: (m['tcg'] ?? 'yugioh').toString(),
      initialScore: asInt(m['initialScore'], 8000),
      status: (m['status'] ?? 'lobby').toString(),
      hostUid: (m['hostUid'] ?? '').toString(),
      createdAt: asInt(m['createdAt']),
      startedAt: m['startedAt'] != null ? asInt(m['startedAt']) : null,
      endedAt: m['endedAt'] != null ? asInt(m['endedAt']) : null,
      durationSec: m['durationSec'] != null ? asInt(m['durationSec']) : null,
      winner: m['winner']?.toString(),
      endReason: m['endReason']?.toString(),
      pairingToken: (m['pairingToken'] ?? '').toString(),
      p1: GamePlayer.fromMap(asStringMap(players['p1'])),
      p2: players['p2'] != null
          ? GamePlayer.fromMap(asStringMap(players['p2']))
          : null,
      assistant: m['assistant'] != null
          ? AssistantDevice.fromMap(asStringMap(m['assistant']))
          : null,
      turnState: TurnState.fromMap(asStringMap(m['turnState'])),
      events: evList,
    );
  }
}

class UserGameSummary {
  UserGameSummary({
    required this.gameId,
    required this.roomCode,
    required this.name,
    required this.tcg,
    required this.status,
    required this.role,
    required this.p1Name,
    required this.p2Name,
    required this.p1Score,
    required this.p2Score,
    required this.cardCount,
    required this.createdAt,
    this.p1Uid,
    this.p2Uid,
    this.winner,
    this.myResult,
    this.endReason,
    this.durationSec,
    this.endedAt,
  });

  final String gameId;
  final String roomCode;
  final String name;
  final String tcg;
  final String status;
  final String role;
  final String? p1Uid;
  final String? p2Uid;
  final String p1Name;
  final String p2Name;
  final int p1Score;
  final int p2Score;
  final String? winner;
  final String? myResult; // 'win' | 'loss' | 'draw' | 'neutral'
  final String? endReason;
  final int cardCount;
  final int? durationSec;
  final int createdAt;
  final int? endedAt;

  factory UserGameSummary.fromMap(Map<String, dynamic> m) => UserGameSummary(
        gameId: (m['gameId'] ?? '').toString(),
        roomCode: (m['roomCode'] ?? '').toString(),
        name: (m['name'] ?? 'Sala').toString(),
        tcg: (m['tcg'] ?? 'yugioh').toString(),
        status: (m['status'] ?? 'lobby').toString(),
        role: (m['role'] ?? 'player').toString(),
        p1Uid: m['p1Uid']?.toString(),
        p2Uid: m['p2Uid']?.toString(),
        p1Name: (m['p1Name'] ?? 'P1').toString(),
        p2Name: (m['p2Name'] ?? 'Práctica Solo').toString(),
        p1Score: asInt(m['p1Score'], 8000),
        p2Score: asInt(m['p2Score'], 8000),
        winner: m['winner']?.toString(),
        myResult: m['myResult']?.toString(),
        endReason: m['endReason']?.toString(),
        cardCount: asInt(m['cardCount']),
        durationSec: m['durationSec'] != null ? asInt(m['durationSec']) : null,
        createdAt: asInt(m['createdAt']),
        endedAt: m['endedAt'] != null ? asInt(m['endedAt']) : null,
      );
}

class CardUsageStat {
  CardUsageStat({
    required this.passcode,
    required this.nameEs,
    required this.nameEn,
    required this.type,
    required this.imageUrl,
    required this.officialUrl,
    required this.count,
    required this.lastPlayedAt,
    this.atk,
    this.def,
  });

  final String passcode;
  final String nameEs;
  final String nameEn;
  final String type;
  final String imageUrl;
  final String officialUrl;
  final int? atk;
  final int? def;
  final int count;
  final int lastPlayedAt;

  factory CardUsageStat.fromMap(Map<String, dynamic> m) => CardUsageStat(
        passcode: (m['passcode'] ?? '').toString(),
        nameEs: (m['nameEs'] ?? m['nameEn'] ?? '').toString(),
        nameEn: (m['nameEn'] ?? '').toString(),
        type: (m['type'] ?? 'Card').toString(),
        imageUrl: (m['imageUrl'] ?? '').toString(),
        officialUrl: (m['officialUrl'] ?? '').toString(),
        atk: m['atk'] != null ? asInt(m['atk']) : null,
        def: m['def'] != null ? asInt(m['def']) : null,
        count: asInt(m['count'], 1),
        lastPlayedAt: asInt(m['lastPlayedAt']),
      );

  Map<String, dynamic> toMap() => {
        'passcode': passcode,
        'nameEs': nameEs,
        'nameEn': nameEn,
        'type': type,
        'imageUrl': imageUrl,
        'officialUrl': officialUrl,
        if (atk != null) 'atk': atk,
        if (def != null) 'def': def,
        'count': count,
        'lastPlayedAt': lastPlayedAt,
      };
}

class UserStats {
  UserStats({
    required this.uid,
    required this.totalGames,
    required this.wins,
    required this.losses,
    required this.draws,
    required this.currentStreak,
    required this.bestStreak,
    required this.totalDurationSec,
    required this.winDurationSecSum,
    required this.totalTurns,
    required this.totalCardsPlayed,
    required this.biggestHit,
    required this.cardUsage,
    required this.countedGames,
    required this.updatedAt,
  });

  final String uid;
  final int totalGames;
  final int wins;
  final int losses;
  final int draws;
  final int currentStreak;
  final int bestStreak;
  final int totalDurationSec;
  final int winDurationSecSum;
  final int totalTurns;
  final int totalCardsPlayed;
  final int biggestHit;
  final Map<String, CardUsageStat> cardUsage;
  final Map<String, bool> countedGames;
  final int updatedAt;

  factory UserStats.fromMap(Map<String, dynamic> m) {
    final cuRaw = asStringMap(m['cardUsage']);
    final cuMap = <String, CardUsageStat>{};
    cuRaw.forEach((k, v) {
      cuMap[k] = CardUsageStat.fromMap(asStringMap(v));
    });
    final cgRaw = asStringMap(m['countedGames']);
    final cgMap = <String, bool>{};
    cgRaw.forEach((k, v) {
      if (v == true) cgMap[k] = true;
    });

    return UserStats(
      uid: (m['uid'] ?? '').toString(),
      totalGames: asInt(m['totalGames']),
      wins: asInt(m['wins']),
      losses: asInt(m['losses']),
      draws: asInt(m['draws']),
      currentStreak: asInt(m['currentStreak']),
      bestStreak: asInt(m['bestStreak']),
      totalDurationSec: asInt(m['totalDurationSec']),
      winDurationSecSum: asInt(m['winDurationSecSum']),
      totalTurns: asInt(m['totalTurns']),
      totalCardsPlayed: asInt(m['totalCardsPlayed']),
      biggestHit: asInt(m['biggestHit']),
      cardUsage: cuMap,
      countedGames: cgMap,
      updatedAt: asInt(m['updatedAt']),
    );
  }
}

class CardIdentificationResult {
  CardIdentificationResult({
    required this.detected,
    required this.confidence,
    required this.reason,
    this.passcode,
    this.nameEn,
    this.nameEs,
  });

  final bool detected;
  final String? passcode;
  final String? nameEn;
  final String? nameEs;
  final String confidence;
  final String reason;
}
