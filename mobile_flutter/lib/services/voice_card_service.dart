import 'dart:async';
import 'package:speech_to_text/speech_recognition_error.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

enum VoiceCommandType { card, passTurn }

class SpokenCardCommand {
  const SpokenCardCommand({
    required this.type,
    required this.trigger,
    required this.cardQuery,
    required this.rawTranscript,
  });

  final VoiceCommandType type;
  final String trigger;
  final String cardQuery;
  final String rawTranscript;
}

class VoiceCardService {
  final SpeechToText _stt = SpeechToText();

  bool _initialized = false;
  bool _enabled = false;
  bool _pausedForWork = false;
  bool _startingSession = false;
  String? _localeId;
  Timer? _restartTimer;
  Timer? _partialCommitTimer;
  Timer? _watchdogTimer;
  DateTime _sessionStartedAt = DateTime.fromMillisecondsSinceEpoch(0);
  DateTime _lastSpeechActivityAt = DateTime.fromMillisecondsSinceEpoch(0);
  String _lastHandledNormalized = '';
  DateTime _lastHandledAt = DateTime.fromMillisecondsSinceEpoch(0);

  void Function(String transcript)? onTranscript;
  void Function(SpokenCardCommand cmd)? onCommandDetected;
  void Function(bool listening, String statusLabel)? onStateChanged;

  bool get isEnabled => _enabled;
  bool get isListening => _stt.isListening;

  static String _foldAccents(String input) {
    return input
        .toLowerCase()
        .replaceAll('á', 'a')
        .replaceAll('é', 'e')
        .replaceAll('í', 'i')
        .replaceAll('ó', 'o')
        .replaceAll('ú', 'u')
        .replaceAll('ü', 'u')
        .replaceAll('ñ', 'n');
  }

  /// Extracts either a duel card command ("Invoco ...", "Activo ...", "Coloco ...", "Juego ...", "Efecto de ...")
  /// OR a turn-pass command ("Paso", "Paso turno", "Termino mi turno", "Tu turno")
  /// while ignoring ordinary table chatter.
  static SpokenCardCommand? extractCommand(String rawTranscript) {
    final cleaned = rawTranscript.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (cleaned.length < 4) return null;

    final folded = _foldAccents(cleaned)
        .replaceAll(RegExp(r'[.,;:!?¡¿"-]'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();

    // 1. Check card invocation triggers first
    final triggerRegex = RegExp(
      r'\b(special\s+summon|normal\s+summon|efecto\s+de|invoco|invocar|invoca|activo|activar|activa|coloco|colocar|seteo|setear|juego|jugar|uso|usar|efecto|summon|activate|play)\b',
    );

    final matches = triggerRegex.allMatches(folded).toList();
    if (matches.isNotEmpty) {
      final last = matches.last;
      final trigger = last.group(1)!;
      // Extract tail from folded-aligned original string safely
      final origMatches = RegExp(
        r'\b(special\s+summon|normal\s+summon|efecto\s+de|invoco|invocar|invoca|activo|activar|activa|coloco|colocar|seteo|setear|juego|jugar|uso|usar|efecto|summon|activate|play)\b',
        caseSensitive: false,
      ).allMatches(cleaned).toList();
      var tail = origMatches.isNotEmpty
          ? cleaned.substring(origMatches.last.end).trim()
          : folded.substring(last.end).trim();

      if (tail.isNotEmpty) {
        final leadingFiller = RegExp(
          r'^(?:(?:de\s+modo\s+(?:especial|normal)|por\s+(?:fusi[oó]n|sincron[ií]a|xyz|enlace|link|ritual|p[eé]ndulo)|en\s+(?:posici[oó]n\s+de\s+)?(?:ataque|defensa)|la\s+carta|el\s+efecto\s+de|efecto\s+de|el\s+monstruo|la\s+magia|la\s+trampa|a\s+mi|a\s+la|al|a|el|la|los|las|un|una|mi|tu|de|del|the|my|an?)\b[\s,:.-]*)+',
          caseSensitive: false,
        );
        tail = tail.replaceFirst(leadingFiller, '').trim();

        final trailingFiller = RegExp(
          r'(?:[\s,.-]*\b(?:en\s+(?:posici[oó]n\s+de\s+)?(?:ataque|defensa)|boca\s+(?:arriba|abajo)|desde\s+(?:la\s+mano|el\s+cementerio|el\s+deck|el\s+extra\s+deck|mi\s+mano)|de\s+modo\s+(?:especial|normal)|y\s+(?:voy\s+a|pongo|invoco|activo|paso|termino).*|por\s+favor|gracias|listo|ya)\b[\s,.-]*)+$',
          caseSensitive: false,
        );
        tail = tail.replaceFirst(trailingFiller, '').trim();
        tail = tail
            .replaceAll(RegExp(r'^[\s,.:;!?¡¿"-]+|[\s,.:;!?¡¿"-]+$'), '')
            .trim();

        if (tail.length >= 3) {
          return SpokenCardCommand(
            type: VoiceCommandType.card,
            trigger: trigger,
            cardQuery: tail,
            rawTranscript: cleaned,
          );
        }
      }
    }

    // 2. Check turn-pass commands ("Paso", "Paso turno", "Termino mi turno", "Tu turno", "Pass")
    // Avoid false positives like "¿Qué pasó ayer?" by requiring clean standalone/turn-end phrasing.
    final explicitTurnPass = RegExp(
      r'\b(paso\s+(?:el\s+|mi\s+|de\s+)?turno|te\s+paso(?:\s+el\s+turno)?|termino\s+(?:el\s+|mi\s+)?turno|fin\s+de\s+turno|tu\s+turno|pass\s+turn|end\s+turn)\b',
    );
    final standalonePass = RegExp(
      r'^(?:bueno\s+|dale\s+|ok\s+|listo\s+|ya\s+|yo\s+|eh\s+|y\s+)*(?:paso|pass)(?:\s+(?:listo|ya|dale|che))?$',
    );

    if (explicitTurnPass.hasMatch(folded) || standalonePass.hasMatch(folded)) {
      return SpokenCardCommand(
        type: VoiceCommandType.passTurn,
        trigger: 'paso',
        cardQuery: '',
        rawTranscript: cleaned,
      );
    }

    return null;
  }

  Future<({bool ok, String? error})> start() async {
    _enabled = true;
    _pausedForWork = false;
    _restartTimer?.cancel();

    if (!_initialized) {
      try {
        _initialized = await _stt.initialize(
          onStatus: _handleStatus,
          onError: _handleError,
          debugLogging: false,
        );
      } catch (e) {
        _enabled = false;
        return (ok: false, error: 'Error iniciando micrófono: $e');
      }

      if (!_initialized) {
        _enabled = false;
        return (
          ok: false,
          error:
              'Reconocimiento de voz no disponible o permiso de micrófono denegado.',
        );
      }

      try {
        final locales = await _stt.locales();
        final ar = locales
            .where((l) => l.localeId.toLowerCase().replaceAll('-', '_') == 'es_ar')
            .firstOrNull;
        final anyEs = locales
            .where((l) => l.localeId.toLowerCase().startsWith('es'))
            .firstOrNull;
        _localeId = ar?.localeId ?? anyEs?.localeId;
      } catch (_) {
        _localeId = null;
      }
    }

    _startWatchdog();
    await _startListenSession();
    return (ok: true, error: null);
  }

  Future<void> stop() async {
    _enabled = false;
    _pausedForWork = false;
    _watchdogTimer?.cancel();
    _restartTimer?.cancel();
    _partialCommitTimer?.cancel();
    try {
      await _stt.cancel();
    } catch (_) {}
    onStateChanged?.call(false, 'VOZ OFF');
  }

  /// Force-recovers a stuck Android SpeechRecognizer (e.g. after minimizing or long idle).
  Future<void> forceRecover() async {
    if (!_enabled) return;
    _pausedForWork = false;
    _restartTimer?.cancel();
    _partialCommitTimer?.cancel();
    try {
      await _stt.cancel();
    } catch (_) {}
    await Future<void>.delayed(const Duration(milliseconds: 350));
    if (_enabled && !_pausedForWork) {
      _startWatchdog();
      await _startListenSession();
    }
  }

  /// Temporarily pauses listening while resolving a card, passing turn, or playing chime.
  Future<void> setPausedForWork(bool paused) async {
    _pausedForWork = paused;
    _partialCommitTimer?.cancel();
    if (!_enabled) return;
    if (paused) {
      _restartTimer?.cancel();
      try {
        await _stt.cancel();
      } catch (_) {}
    } else {
      _scheduleRestart(delayMs: 420);
    }
  }

  void _startWatchdog() {
    _watchdogTimer?.cancel();
    // Every 3.5s, ensure Android SpeechRecognizer hasn't silently died or hung
    _watchdogTimer = Timer.periodic(const Duration(milliseconds: 3500), (_) {
      if (!_enabled || _pausedForWork || _startingSession) return;
      final now = DateTime.now();
      if (!_stt.isListening) {
        _scheduleRestart(delayMs: 250);
        return;
      }
      // If a single Android recognition session stays open >24s with no fresh speech,
      // cycle it cleanly before Google's recognizer silently stalls.
      final sessionAgeSec = now.difference(_sessionStartedAt).inSeconds;
      final idleAgeSec = now.difference(_lastSpeechActivityAt).inSeconds;
      if (sessionAgeSec >= 24 && idleAgeSec >= 6) {
        forceRecover();
      }
    });
  }

  Future<void> _startListenSession() async {
    if (!_enabled || _pausedForWork || !_initialized || _startingSession) return;
    if (_stt.isListening) return;

    _startingSession = true;
    try {
      _sessionStartedAt = DateTime.now();
      _lastSpeechActivityAt = _sessionStartedAt;
      await _stt.listen(
        onResult: _handleResult,
        listenOptions: SpeechListenOptions(
          localeId: _localeId,
          listenFor: const Duration(seconds: 28),
          pauseFor: const Duration(seconds: 4),
          partialResults: true,
          cancelOnError: false,
          listenMode: ListenMode.dictation,
        ),
      );
      onStateChanged?.call(true, 'ESCUCHANDO ("INVOCO..." / "ACTIVO..." / "PASO")');
    } catch (_) {
      try {
        await _stt.cancel();
      } catch (_) {}
      _scheduleRestart(delayMs: 1000);
    } finally {
      _startingSession = false;
    }
  }

  void _handleStatus(String status) {
    if (!_enabled) return;
    if (status == SpeechToText.listeningStatus) {
      onStateChanged?.call(true, 'ESCUCHANDO ("INVOCO..." / "ACTIVO..." / "PASO")');
    } else if (status == SpeechToText.doneStatus ||
        status == SpeechToText.notListeningStatus) {
      if (!_pausedForWork) {
        _scheduleRestart(delayMs: 550);
      }
    }
  }

  void _handleError(SpeechRecognitionError error) {
    if (!_enabled) return;
    if (error.errorMsg == 'error_permission') {
      _enabled = false;
      _watchdogTimer?.cancel();
      onStateChanged?.call(false, 'PERMISO DE MICRÓFONO DENEGADO');
      return;
    }
    if (!_pausedForWork) {
      // Explicitly cancel stuck Android SpeechRecognizer binder on busy/client/audio errors
      if (error.errorMsg == 'error_busy' ||
          error.errorMsg == 'error_client' ||
          error.errorMsg == 'error_audio_error' ||
          error.errorMsg == 'error_server_disconnected') {
        _stt.cancel().catchError((_) {});
        _scheduleRestart(delayMs: 1100);
      } else {
        _scheduleRestart(delayMs: 650);
      }
    }
  }

  void _scheduleRestart({int delayMs = 600}) {
    _restartTimer?.cancel();
    if (!_enabled || _pausedForWork) return;
    _restartTimer = Timer(Duration(milliseconds: delayMs), () {
      if (_enabled && !_pausedForWork) {
        _startListenSession();
      }
    });
  }

  void _handleResult(SpeechRecognitionResult result) {
    if (!_enabled || _pausedForWork) return;
    final words = result.recognizedWords.trim();
    if (words.isEmpty) return;

    _lastSpeechActivityAt = DateTime.now();
    onTranscript?.call(words);
    final cmd = extractCommand(words);
    if (cmd == null) {
      _partialCommitTimer?.cancel();
      return;
    }

    if (result.finalResult) {
      _partialCommitTimer?.cancel();
      _emitCommandDeduped(cmd);
    } else if (cmd.type == VoiceCommandType.passTurn ||
        cmd.cardQuery.length >= 4) {
      final settleMs = cmd.type == VoiceCommandType.passTurn ? 850 : 1200;
      _partialCommitTimer?.cancel();
      _partialCommitTimer = Timer(Duration(milliseconds: settleMs), () {
        if (_enabled && !_pausedForWork) {
          _emitCommandDeduped(cmd);
        }
      });
    }
  }

  void _emitCommandDeduped(SpokenCardCommand cmd) {
    final norm = cmd.type == VoiceCommandType.passTurn
        ? '__PASS_TURN__'
        : _foldAccents(cmd.cardQuery);
    final cooldownSec = cmd.type == VoiceCommandType.passTurn ? 4 : 8;
    final now = DateTime.now();
    if (norm == _lastHandledNormalized &&
        now.difference(_lastHandledAt).inSeconds < cooldownSec) {
      return;
    }
    _lastHandledNormalized = norm;
    _lastHandledAt = now;
    onCommandDetected?.call(cmd);
  }

  void dispose() {
    _enabled = false;
    _watchdogTimer?.cancel();
    _restartTimer?.cancel();
    _partialCommitTimer?.cancel();
    try {
      _stt.cancel();
    } catch (_) {}
  }
}
