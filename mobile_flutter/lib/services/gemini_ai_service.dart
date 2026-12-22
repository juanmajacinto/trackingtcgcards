import 'dart:convert';
import 'dart:typed_data';
import 'package:firebase_ai/firebase_ai.dart';
import '../models/tcg_models.dart';
import 'device_service.dart';

class GeminiAiService {
  static const List<String> _visionModels = [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
  ];

  // Fast models first for real-time card descriptions (~1s response)
  static const List<String> _explainModels = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
  ];

  // Stronger reasoning model first for Judge Q&A (chains, PSCT timing, rulings)
  static const List<String> _reasoningModels = [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ];

  static Future<String> _generateWithFallback({
    required List<String> models,
    required List<Content> contents,
    bool jsonMode = false,
  }) async {
    Object? lastErr;
    for (final modelName in models) {
      try {
        final model = FirebaseAI.googleAI().generativeModel(
          model: modelName,
          generationConfig: GenerationConfig(
            temperature: jsonMode ? 0.1 : 0.35,
            responseMimeType: jsonMode ? 'application/json' : null,
          ),
        );
        final res = await model.generateContent(contents);
        final text = res.text?.trim();
        if (text != null && text.isNotEmpty) {
          return text;
        }
      } catch (e) {
        lastErr = e;
      }
    }
    throw Exception(
      lastErr?.toString() ?? 'No se pudo contactar a Firebase AI Logic.',
    );
  }

  static String _stripFences(String raw) {
    final m = RegExp(r'```(?:json)?\s*([\s\S]*?)```', caseSensitive: false)
        .firstMatch(raw);
    return (m != null ? m.group(1)! : raw).trim();
  }

  static Future<CardIdentificationResult> identifyYgoCardFromPhoto(
    Uint8List jpegBytes,
  ) async {
    const prompt = '''
Eres un identificador experto de cartas físicas de Yu-Gi-Oh! (en inglés o español).
Analiza esta foto tomada desde un celular Android escáner en una mesa.
Responde ÚNICAMENTE un objeto JSON válido con esta estructura exacta:
{
  "detected": boolean,
  "passcode": string | null,
  "nameEn": string | null,
  "nameEs": string | null,
  "confidence": "high" | "medium" | "low",
  "reason": string
}

Reglas:
- La carta puede estar MUY cerca de la cámara, parcialmente cortada en los bordes, girada 90° o 180°, inclinada, ligeramente desenfocada o con reflejo del folio protector. Reconocela igualmente usando cualquier pista visible (ilustración, título parcial en inglés o español, ATK/DEF, nivel, atributo o fragmentos del texto).
- Solo responde "detected": false si genuinamente NO hay ninguna carta de Yu-Gi-Oh! visible (por ejemplo mesa vacía, techo o mano tapándola por completo).
- Si se ve el código numérico de 8 dígitos en la esquina inferior izquierda, ponelo en "passcode" (solo dígitos). Si quedó fuera de cuadro o borroso, poné null y completá "nameEn" y "nameEs".
- Identifica SIEMPRE el nombre oficial en inglés ("nameEn") aunque la carta esté en español, y también "nameEs".
''';

    final raw = await _generateWithFallback(
      models: _visionModels,
      contents: [
        Content.multi([
          TextPart(prompt),
          InlineDataPart('image/jpeg', jpegBytes),
        ]),
      ],
      jsonMode: true,
    );

    try {
      final decoded = jsonDecode(_stripFences(raw));
      if (decoded is Map<String, dynamic>) {
        final rawPasscode = decoded['passcode']?.toString() ?? '';
        final digits = rawPasscode.replaceAll(RegExp(r'\D'), '');
        final conf = decoded['confidence']?.toString() ?? 'medium';
        return CardIdentificationResult(
          detected: decoded['detected'] == true,
          passcode: digits.isNotEmpty ? digits : null,
          nameEn: decoded['nameEn']?.toString().trim(),
          nameEs: decoded['nameEs']?.toString().trim(),
          confidence:
              (conf == 'high' || conf == 'medium' || conf == 'low') ? conf : 'medium',
          reason: decoded['reason']?.toString() ?? '',
        );
      }
    } catch (_) {
      // Fallback below
    }

    return CardIdentificationResult(
      detected: false,
      confidence: 'low',
      reason: 'No se pudo leer la respuesta de visión.',
    );
  }

  static Future<List<String>> translateYgoNameToEnglish(
    String spanishTerm,
  ) async {
    final safe = spanishTerm.replaceAll('"', '');
    final prompt = '''
Traduce este término o nombre parcial de carta de Yu-Gi-Oh! del español al nombre oficial en inglés del TCG.
Devuelve SOLO un JSON array de 1 a 3 strings en inglés (sin texto extra).
Ejemplo: "Mago Oscuro" -> ["Dark Magician"]
Ejemplo: "Agujero Oscuro" -> ["Dark Hole"]
Entrada: "$safe"
''';

    try {
      final raw = await _generateWithFallback(
        models: _visionModels,
        contents: [Content.text(prompt)],
        jsonMode: true,
      );
      final parsed = jsonDecode(_stripFences(raw));
      if (parsed is List) {
        return parsed
            .map((e) => e.toString().trim())
            .where((s) => s.length > 1)
            .take(3)
            .toList();
      }
    } catch (_) {
      // Non-fatal
    }
    return const [];
  }

  static String _summarizeRecentHistory(GameRoom room, {int maxEvents = 12}) {
    final recent = room.events.length > maxEvents
        ? room.events.sublist(room.events.length - maxEvents)
        : room.events;
    if (recent.isEmpty) return 'Inicio del duelo (sin jugadas previas).';

    return recent.map((ev) {
      final time = formatMatchMinute(ev.matchElapsedSec);
      final turn = 'Turno ${ev.turnNumber == 0 ? 1 : ev.turnNumber}';
      if (ev.kind == 'card' && ev.card != null) {
        final who = ev.playedBySlot == 'p1'
            ? room.p1.displayName
            : ev.playedBySlot == 'p2' && room.p2 != null
                ? room.p2!.displayName
                : 'Jugador';
        return '- [$time | $turn] $who jugó "${ev.card!.nameEs}" (${ev.card!.nameEn} - ${ev.card!.type})';
      }
      if (ev.kind == 'score') {
        final d = ev.delta ?? 0;
        final sign = d >= 0 ? '+' : '';
        return '- [$time | $turn] Score: ${ev.playerName} $sign$d LP (ahora ${ev.newScore})';
      }
      if (ev.kind == 'turn') {
        return '- [$time] Turno ${ev.turnNumber} de ${ev.playerName}';
      }
      return '- [$time] ${ev.text ?? ''}';
    }).join('\n');
  }

  static Future<String> explainCardInMatchContext(
    CardData card,
    GameRoom room,
  ) async {
    final activePlayer = room.turnState.activeSlot == 'p1'
        ? room.p1.displayName
        : room.turnState.activeSlot == 'p2' && room.p2 != null
            ? room.p2!.displayName
            : 'No definido';

    final history = _summarizeRecentHistory(room, maxEvents: 12);

    final prompt = '''
Eres un Juez oficial y relator amigable de Yu-Gi-Oh! que ayuda a dos personas jugando en casa en español claro.

REGLA DE ORO: NUNCA inventes efectos. Basate EXCLUSIVAMENTE en el texto oficial de la carta provisto abajo.

=== ESTADO DEL DUELO ===
- Sala: ${room.name}
- Jugador 1: ${room.p1.displayName} (${room.p1.score} LP)
- Jugador 2: ${room.p2 != null ? '${room.p2!.displayName} (${room.p2!.score} LP)' : 'Esperando'}
- Turno actual: Turno ${room.turnState.turnNumber == 0 ? 1 : room.turnState.turnNumber} — Turno de: $activePlayer (Fase: ${room.turnState.phase})

=== ÚLTIMAS JUGADAS ===
$history

=== CARTA RECIÉN JUGADA ===
- Nombre ES: ${card.nameEs}
- Nombre EN: ${card.nameEn}
- Tipo: ${card.type}${card.atk != null ? ' | ATK ${card.atk} / DEF ${card.def ?? '?'}' : ''}${card.level != null ? ' | Nivel/Rango ${card.level}' : ''}
- Texto oficial EN (PSCT): ${card.descEn}

Responde de forma MUY clara, directa y corta (máximo 140 palabras). NO incluyas saludos ni introducción; empezá directamente por la primera viñeta usando exactamente estos 3 puntos:
• **Qué hace en criollo:** traducción fiel y explicación simple de su efecto real.
• **Cuándo se puede usar:** en qué fase/turno se activa, si tiene costo o condición.
• **En esta jugada:** 1 o 2 líneas conectando con el contexto actual o consejo clave de regla.
''';

    return _generateWithFallback(
      models: _explainModels,
      contents: [Content.text(prompt)],
      jsonMode: false,
    );
  }

  static Future<String> askJudgeQuestion({
    required GameRoom room,
    required MatchEvent targetEvent,
    required String question,
  }) async {
    final history = _summarizeRecentHistory(room, maxEvents: 16);
    final recentCards = <String, CardData>{};
    for (final ev in room.events.reversed) {
      if (ev.kind == 'card' && ev.card != null && recentCards.length < 8) {
        recentCards[ev.card!.passcode] = ev.card!;
      }
    }
    if (targetEvent.card != null) {
      recentCards[targetEvent.card!.passcode] = targetEvent.card!;
    }

    final cardsRef = recentCards.values
        .map((c) => '[${c.nameEs} / ${c.nameEn}] (${c.type})\nEN: ${c.descEn}')
        .join('\n\n');

    final prior = targetEvent.judgeMessages
        .map((m) =>
            '${m.role == 'user' ? (m.authorName ?? 'Jugador') : 'Juez IA'}: ${m.text}')
        .join('\n');

    final prompt = '''
Eres un Juez certificado de Yu-Gi-Oh! experto en PSCT, Cadenas, Velocidad de Hechizo y Timing.
Responde en español claro basándote SOLO en los textos oficiales provistos.

=== ESTADO ===
- ${room.p1.displayName}: ${room.p1.score} LP
- ${room.p2 != null ? '${room.p2!.displayName}: ${room.p2!.score} LP' : 'Jugador 2 pendiente'}
- Turno actual: ${room.turnState.turnNumber == 0 ? 1 : room.turnState.turnNumber}

=== LÍNEA DE TIEMPO ===
$history

=== TEXTOS OFICIALES ===
$cardsRef

=== JUGADA CONSULTADA ===
${targetEvent.card != null ? '${targetEvent.card!.nameEs} (${targetEvent.card!.nameEn}) en ${formatMatchMinute(targetEvent.matchElapsedSec)}' : 'Duelo'}

${prior.isNotEmpty ? '=== CONSULTAS PREVIAS ===\n$prior\n' : ''}
=== PREGUNTA ACTUAL ===
$question

Responde directo al grano (primero Sí / No / Depende si aplica) y explica por qué citando el texto oficial.
''';

    return _generateWithFallback(
      models: _reasoningModels,
      contents: [Content.text(prompt)],
      jsonMode: false,
    );
  }
}
