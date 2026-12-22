import 'dart:async';
import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image/image.dart' as img;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import '../models/tcg_models.dart';
import '../services/database_service.dart';
import '../services/device_service.dart';
import '../services/foreground_scanner_service.dart';
import '../services/gemini_ai_service.dart';
import '../services/voice_card_service.dart';
import '../services/ygoprodeck_service.dart';
import '../theme/tactical_theme.dart';
import '../widgets/tactical_widgets.dart';

/// Top-level isolate helper: fixes Samsung EXIF rotation & downscales off the UI thread.
Uint8List _prepareJpegInIsolate(Uint8List rawBytes) {
  final decoded = img.decodeImage(rawBytes);
  if (decoded == null) return rawBytes;
  var oriented = img.bakeOrientation(decoded);
  if (oriented.width > 840 || oriented.height > 840) {
    oriented = oriented.width >= oriented.height
        ? img.copyResize(oriented, width: 840)
        : img.copyResize(oriented, height: 840);
  }
  return Uint8List.fromList(img.encodeJpg(oriented, quality: 82));
}

enum _DetectorStage {
  idle,
  moving,
  stabilizing,
  analyzing,
  logged,
  noCard,
  duplicate,
  error,
}

class AssistantScannerScreen extends StatefulWidget {
  const AssistantScannerScreen({
    super.key,
    required this.gameId,
    required this.profile,
  });

  final String gameId;
  final UserProfile profile;

  @override
  State<AssistantScannerScreen> createState() => _AssistantScannerScreenState();
}

class _AssistantScannerScreenState extends State<AssistantScannerScreen>
    with WidgetsBindingObserver {
  CameraController? _cameraController;
  StreamSubscription<GameRoom?>? _roomSub;
  Timer? _heartbeatTimer;

  GameRoom? _room;
  bool _cameraReady = false;
  String? _cameraError;
  bool _autoScan = true;
  bool _voiceOn = false;
  bool _voiceListening = false;
  bool _voiceBusy = false;
  String _voiceHeardText = '';
  final VoiceCardService _voiceService = VoiceCardService();
  bool _soundOn = true;
  bool _torchOn = false;
  bool _oledStealth = false;
  String _sensitivity = 'medium'; // low | medium | high

  // Zoom controls (helpful when card is close or far from lens)
  double _minZoom = 1.0;
  double _maxZoom = 1.0;
  double _currentZoom = 1.0;

  _DetectorStage _stage = _DetectorStage.idle;
  String _statusText = 'AUTO LISTO // ACERCÁ O APOYÁ UNA CARTA';
  double _lockProgress = 0.0;

  // Upgraded full-frame Y-plane scene-change + stability detector (0 API cost while idle)
  bool _analyzing = false;
  bool _streaming = false;
  DateTime _lastFrameCheck = DateTime.fromMillisecondsSinceEpoch(0);
  Uint8List? _prevGrid;
  Uint8List? _baselineGrid;
  DateTime? _stillSince;
  String? _lastCardPasscode;
  DateTime? _lastCardAt;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WakelockPlus.enable();
    DeviceService.saveActiveSession(widget.gameId, 'assistant');
    DeviceService.loadSoundEnabled().then((on) {
      if (mounted) setState(() => _soundOn = on);
    });
    _initRoomAndService();
    _initCamera();
    _setupVoiceCallbacks();
    DeviceService.loadVoiceEnabled().then((wasOn) {
      if (mounted && wasOn && !_voiceOn) {
        _toggleVoice(persist: false);
      }
    });
  }

  void _setupVoiceCallbacks() {
    _voiceService.onStateChanged = (listening, label) {
      if (!mounted) return;
      setState(() {
        _voiceListening = listening;
        if (!listening && !_voiceOn) {
          _voiceHeardText = '';
        }
      });
    };
    _voiceService.onTranscript = (words) {
      if (!mounted) return;
      setState(() => _voiceHeardText = words);
    };
    _voiceService.onCommandDetected = (cmd) {
      _handleVoiceCommand(cmd);
    };
  }

  Future<void> _toggleVoice({bool persist = true}) async {
    if (_voiceOn) {
      await _voiceService.stop();
      if (persist) await DeviceService.setVoiceEnabled(false);
      if (mounted) {
        setState(() {
          _voiceOn = false;
          _voiceListening = false;
          _voiceHeardText = '';
        });
      }
      return;
    }

    final res = await _voiceService.start();
    if (!mounted) return;
    if (res.ok) {
      if (persist) await DeviceService.setVoiceEnabled(true);
      setState(() {
        _voiceOn = true;
        _voiceListening = true;
        _statusText = 'VOZ ACTIVA // DECÍ "INVOCO...", "ACTIVO..." O "PASO"';
      });
      DeviceService.feedbackTurn();
    } else {
      setState(() {
        _voiceOn = false;
        _stage = _DetectorStage.error;
        _statusText = (res.error ?? 'VOZ NO DISPONIBLE').toUpperCase();
      });
      DeviceService.feedbackError();
    }
  }

  Future<void> _handleVoiceCommand(SpokenCardCommand cmd) async {
    final room = _room;
    if (room == null || room.status == 'finished' || _voiceBusy) return;

    // 1. Handle hands-free turn passing ("Paso" / "Paso turno" / "Termino mi turno")
    if (cmd.type == VoiceCommandType.passTurn) {
      _voiceBusy = true;
      await _voiceService.setPausedForWork(true);
      try {
        final String nextSlot;
        final bool soloNext;
        if (room.p2 == null) {
          nextSlot = 'p1';
          soloNext = room.status == 'active';
        } else if (room.status == 'lobby' || room.turnState.activeSlot == null) {
          nextSlot = 'p1';
          soloNext = false;
        } else {
          nextSlot = room.turnState.activeSlot == 'p1' ? 'p2' : 'p1';
          soloNext = false;
        }

        await DatabaseService.claimPlayerTurn(
          room,
          nextSlot,
          allowSoloNext: soloNext,
        ).timeout(const Duration(seconds: 8));

        final nextName = nextSlot == 'p1'
            ? room.p1.displayName
            : (room.p2?.displayName ?? room.p1.displayName);
        if (mounted) {
          setState(() {
            _stage = _DetectorStage.logged;
            _statusText =
                '⏱ TURNO PASADO POR VOZ → ${nextSlot.toUpperCase()} · ${nextName.toUpperCase()}';
            _voiceHeardText = '';
          });
        }
        DeviceService.feedbackTurn();
      } catch (e) {
        if (mounted) {
          setState(() {
            _stage = _DetectorStage.error;
            _statusText = 'ERROR AL PASAR TURNO // $e';
          });
        }
        DeviceService.feedbackError();
      } finally {
        _voiceBusy = false;
        await Future<void>.delayed(const Duration(milliseconds: 450));
        await _voiceService.setPausedForWork(false);
        Future.delayed(const Duration(milliseconds: 1600), () {
          if (mounted && !_analyzing && !_voiceBusy) {
            setState(() {
              _stage = _DetectorStage.idle;
              _statusText = _voiceOn
                  ? 'LISTO // CÁMARA O VOZ ("INVOCO...", "ACTIVO...", "PASO")'
                  : 'AUTO LISTO // ACERCÁ O APOYÁ SIGUIENTE CARTA';
            });
          }
        });
      }
      return;
    }

    // 2. Handle spoken card recognition ("Invoco...", "Activo...", etc.)
    _voiceBusy = true;
    await _voiceService.setPausedForWork(true);
    if (mounted) {
      setState(() {
        _stage = _DetectorStage.analyzing;
        _statusText =
            'VOZ (${cmd.trigger.toUpperCase()}) // BUSCANDO "${cmd.cardQuery.toUpperCase()}"...';
      });
    }
    DeviceService.feedbackCapture();

    try {
      // Strictly never pass raw spoken text as nameEs — only resolve to canonical official API card!
      CardData? official = await YgoProDeckService.lookupCard(
        nameEn: cmd.cardQuery,
      ).timeout(const Duration(seconds: 8));

      if (official == null) {
        final resolved = await GeminiAiService.resolveSpokenYgoCardName(
          cmd.cardQuery,
        ).timeout(const Duration(seconds: 10));
        if (resolved.matched && resolved.nameEn != null && resolved.nameEn!.isNotEmpty) {
          official = await YgoProDeckService.lookupCard(
            nameEn: resolved.nameEn,
          ).timeout(const Duration(seconds: 8));
        }
      }

      if (official == null) {
        if (mounted) {
          setState(() {
            _stage = _DetectorStage.noCard;
            _statusText =
                'VOZ // NO ENCONTRÉ "${cmd.cardQuery.toUpperCase()}"';
          });
        }
        DeviceService.feedbackError();
        return;
      }

      final foundCard = official;

      // Shared 12s anti-duplicate guard with camera scanner!
      if (_lastCardPasscode == foundCard.passcode &&
          _lastCardAt != null &&
          DateTime.now().difference(_lastCardAt!).inSeconds < 12) {
        if (mounted) {
          setState(() {
            _stage = _DetectorStage.duplicate;
            _statusText = 'YA REGISTRADA // ${foundCard.officialTitle.toUpperCase()}';
          });
        }
        return;
      }

      await DatabaseService.logCardPlay(
        room: room,
        card: foundCard,
        source: 'voice',
        confidence: 'high',
      ).timeout(const Duration(seconds: 10));

      _lastCardPasscode = foundCard.passcode;
      _lastCardAt = DateTime.now();
      await ForegroundScannerService.updateStatus(
        'Última (Voz): ${foundCard.officialTitle} (${room.name})',
      );

      if (mounted) {
        setState(() {
          _stage = _DetectorStage.logged;
          _statusText = 'VOZ REGISTRADA // ${foundCard.officialTitle.toUpperCase()}';
          _voiceHeardText = '';
        });
      }
      DeviceService.feedbackSuccess();
    } catch (e) {
      if (mounted) {
        setState(() {
          _stage = _DetectorStage.error;
          _statusText = 'ERROR VOZ // $e';
        });
      }
      DeviceService.feedbackError();
    } finally {
      _voiceBusy = false;
      await Future<void>.delayed(const Duration(milliseconds: 450));
      await _voiceService.setPausedForWork(false);
      Future.delayed(const Duration(milliseconds: 1400), () {
        if (mounted && !_analyzing && !_voiceBusy) {
          setState(() {
            _stage = _DetectorStage.idle;
            _lockProgress = 0;
            _statusText = _voiceOn
                ? 'LISTO // CÁMARA O VOZ ("INVOCO...", "ACTIVO...", "PASO")'
                : 'AUTO LISTO // ACERCÁ O APOYÁ SIGUIENTE CARTA';
          });
        }
      });
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _heartbeatTimer?.cancel();
    _roomSub?.cancel();
    _voiceService.dispose();
    _stopImageStreamSafe();
    _cameraController?.dispose();
    WakelockPlus.disable();
    ForegroundScannerService.stop();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive) {
      if (_voiceOn) {
        _voiceService.setPausedForWork(true);
      }
    } else if (state == AppLifecycleState.resumed) {
      if (_cameraController != null &&
          _cameraReady &&
          !_streaming &&
          !_analyzing) {
        _startImageStreamSafe();
      }
      if (_voiceOn) {
        _voiceService.forceRecover();
      }
    }
  }

  void _initRoomAndService() {
    _roomSub = DatabaseService.watchGameRoom(widget.gameId).listen((room) {
      if (!mounted) return;
      final firstLoad = _room == null && room != null;
      setState(() => _room = room);
      if (firstLoad && room.status != 'finished') {
        ForegroundScannerService.start(room.name);
      }
      if (room != null && room.status == 'finished') {
        DeviceService.clearActiveSession();
        ForegroundScannerService.stop();
        _stopImageStreamSafe();
        _voiceService.stop();
      } else if (room != null) {
        final tcg = getTcgConfig(room.tcg);
        final lpLine = room.p2 != null
            ? '${room.p1.displayName.split(' ').first} ${room.p1.score} vs ${room.p2!.displayName.split(' ').first} ${room.p2!.score} ${tcg.scoreLabel}'
            : '${room.p1.displayName.split(' ').first} ${room.p1.score} ${tcg.scoreLabel} (Solo)';
        ForegroundScannerService.updateStatus('Escaneando · $lpLine');
        // Relay & fulfill any Web-submitted card AI summary/retry with Android's verified App Check token
        DatabaseService.fulfillPendingAiFromAssistant(room);
      }
    });

    DatabaseService.sendAssistantHeartbeat(widget.gameId, 'scanning');
    _heartbeatTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (_room != null && _room!.status != 'finished') {
        DatabaseService.sendAssistantHeartbeat(
          widget.gameId,
          _autoScan ? 'scanning' : 'paused',
        );
      }
    });
  }

  Future<void> _initCamera() async {
    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) {
        if (mounted) {
          setState(() => _cameraError = 'No se detectó cámara en este dispositivo.');
        }
        return;
      }
      final back = cameras.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.back,
        orElse: () => cameras.first,
      );
      final controller = CameraController(
        back,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.yuv420,
      );
      await controller.initialize();
      await controller.setFocusMode(FocusMode.auto);
      final minZ = await controller.getMinZoomLevel();
      final maxZ = await controller.getMaxZoomLevel();
      if (!mounted) {
        await controller.dispose();
        return;
      }
      _cameraController = controller;
      setState(() {
        _cameraReady = true;
        _minZoom = minZ;
        _maxZoom = maxZ;
        _currentZoom = 1.0.clamp(minZ, maxZ);
      });
      await _startImageStreamSafe();
    } catch (e) {
      if (mounted) {
        setState(() => _cameraError = 'Error de cámara: $e');
      }
    }
  }

  Future<void> _setZoom(double target) async {
    final ctrl = _cameraController;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    final clamped = target.clamp(_minZoom, _maxZoom);
    try {
      await ctrl.setZoomLevel(clamped);
      if (mounted) setState(() => _currentZoom = clamped);
    } catch (_) {
      // Ignore zoom error
    }
  }

  Future<void> _tapToFocus(TapDownDetails details, BoxConstraints constraints) async {
    final ctrl = _cameraController;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    final dx = (details.localPosition.dx / constraints.maxWidth).clamp(0.0, 1.0);
    final dy = (details.localPosition.dy / constraints.maxHeight).clamp(0.0, 1.0);
    try {
      await ctrl.setFocusPoint(Offset(dx, dy));
      await ctrl.setExposurePoint(Offset(dx, dy));
      DeviceService.feedbackCapture();
    } catch (_) {
      // Ignore if camera doesn't support focus point
    }
  }

  Future<void> _startImageStreamSafe() async {
    final ctrl = _cameraController;
    if (ctrl == null || !ctrl.value.isInitialized || _streaming) return;
    try {
      _streaming = true;
      await ctrl.startImageStream(_onCameraFrame);
    } catch (_) {
      _streaming = false;
    }
  }

  Future<void> _stopImageStreamSafe() async {
    final ctrl = _cameraController;
    if (ctrl == null || !_streaming) return;
    _streaming = false;
    try {
      if (ctrl.value.isStreamingImages) {
        await ctrl.stopImageStream();
      }
    } catch (_) {
      // Ignore stream stop error
    }
  }

  ({double sceneDiffMin, double motionStill, int stableMs}) get _sensCfg {
    switch (_sensitivity) {
      case 'low':
        return (sceneDiffMin: 14.0, motionStill: 8.5, stableMs: 580);
      case 'high':
        return (sceneDiffMin: 7.0, motionStill: 15.0, stableMs: 260);
      default:
        return (sceneDiffMin: 9.5, motionStill: 11.5, stableMs: 400);
    }
  }

  /// Samples 90% of the full frame (not just a narrow center box!) so close-up,
  /// off-center, or rotated cards ALWAYS register cleanly.
  Uint8List _sampleFullFrameYGrid(CameraImage camImg) {
    const grid = 24;
    final out = Uint8List(grid * grid);
    final plane = camImg.planes.first;
    final bytes = plane.bytes;
    final rowStride = plane.bytesPerRow;
    final w = camImg.width;
    final h = camImg.height;

    final startX = (w * 0.05).round();
    final spanX = (w * 0.90).round();
    final startY = (h * 0.05).round();
    final spanY = (h * 0.90).round();

    var idx = 0;
    for (var gy = 0; gy < grid; gy++) {
      final y = (startY + (spanY * gy ~/ grid)).clamp(0, h - 1);
      final rowOffset = y * rowStride;
      for (var gx = 0; gx < grid; gx++) {
        final x = (startX + (spanX * gx ~/ grid)).clamp(0, w - 1);
        final pos = rowOffset + x;
        out[idx++] = pos < bytes.length ? bytes[pos] : 0;
      }
    }
    return out;
  }

  double _mad(Uint8List a, Uint8List b) {
    var sum = 0;
    for (var i = 0; i < a.length; i++) {
      sum += (a[i] - b[i]).abs();
    }
    return sum / a.length;
  }

  void _onCameraFrame(CameraImage camImg) {
    if (!_autoScan || _analyzing) return;
    if (_room == null || _room!.status == 'finished') return;

    final now = DateTime.now();
    if (now.difference(_lastFrameCheck).inMilliseconds < 140) return;
    _lastFrameCheck = now;

    final grid = _sampleFullFrameYGrid(camImg);
    final prev = _prevGrid;
    _prevGrid = grid;
    if (prev == null) return;

    final cfg = _sensCfg;
    final frameMotion = _mad(grid, prev);
    final baseline = _baselineGrid;

    // Trigger whenever scene meaningfully differs from last baseline (OR first arming!)
    // Works even if card is placed slowly or already held in front of lens!
    final sceneChanged =
        baseline == null || _mad(grid, baseline) >= cfg.sceneDiffMin;

    if (!sceneChanged) {
      _stillSince = null;
      if (mounted && (_stage == _DetectorStage.moving || _stage == _DetectorStage.stabilizing)) {
        setState(() {
          _stage = _DetectorStage.idle;
          _lockProgress = 0;
          _statusText = 'AUTO LISTO // ESPERANDO SIGUIENTE CARTA';
        });
      }
      return;
    }

    if (frameMotion > cfg.motionStill) {
      _stillSince = null;
      if (mounted && (_stage != _DetectorStage.moving || _lockProgress != 0)) {
        setState(() {
          _stage = _DetectorStage.moving;
          _lockProgress = 0;
          _statusText = 'CAMBIO DETECTADO // QUIETO 1 SEGUNDO...';
        });
      }
      return;
    }

    _stillSince ??= now;
    final elapsedMs = now.difference(_stillSince!).inMilliseconds;
    final progress = (elapsedMs / cfg.stableMs).clamp(0.0, 1.0);

    if (mounted) {
      setState(() {
        _stage = _DetectorStage.stabilizing;
        _lockProgress = progress;
        _statusText = 'FIJANDO OBJETIVO ${(progress * 100).round()}%...';
      });
    }

    if (elapsedMs >= cfg.stableMs) {
      _stillSince = null;
      _baselineGrid = Uint8List.fromList(grid);
      _captureAndIdentify(manualForce: false);
    }
  }

  Future<void> _captureAndIdentify({required bool manualForce}) async {
    final ctrl = _cameraController;
    final room = _room;
    if (ctrl == null ||
        !ctrl.value.isInitialized ||
        room == null ||
        room.status == 'finished' ||
        _analyzing) {
      return;
    }

    _analyzing = true;
    if (mounted) {
      setState(() {
        _stage = _DetectorStage.analyzing;
        _lockProgress = 1.0;
        _statusText = 'LOCKED // IDENTIFICANDO CON GEMINI IA...';
      });
    }
    DeviceService.feedbackCapture();

    try {
      await _stopImageStreamSafe();
      final xfile = await ctrl.takePicture();
      final rawBytes = await xfile.readAsBytes();

      // Run Samsung EXIF orientation & resize off the UI thread (3x faster, zero stutter!)
      final uploadBytes = await compute(_prepareJpegInIsolate, rawBytes);

      final idRes = await GeminiAiService.identifyYgoCardFromPhoto(uploadBytes);
      if (!idRes.detected ||
          (idRes.passcode == null && idRes.nameEn == null && idRes.nameEs == null)) {
        if (mounted) {
          setState(() {
            _stage = _DetectorStage.noCard;
            _statusText = manualForce
                ? (idRes.reason.isNotEmpty
                    ? idRes.reason.toUpperCase()
                    : 'NO SE DETECTÓ CARTA CLARA')
                : 'MESA VACÍA // LISTO PARA PRÓXIMA CARTA';
          });
        }
        if (manualForce) DeviceService.feedbackError();
        return;
      }

      if (mounted) {
        setState(() {
          _statusText =
              'YGOPRODECK // ${(idRes.nameEs ?? idRes.nameEn ?? idRes.passcode ?? '').toUpperCase()}';
        });
      }

      final official = await YgoProDeckService.lookupCard(
        passcode: idRes.passcode,
        nameEn: idRes.nameEn,
        nameEs: idRes.nameEs,
      );

      if (official == null) {
        if (mounted) {
          setState(() {
            _stage = _DetectorStage.error;
            _statusText =
                'NO HALLADA: "${idRes.nameEn ?? idRes.nameEs}" — REINTENTÁ';
          });
        }
        DeviceService.feedbackError();
        return;
      }

      if (!manualForce &&
          _lastCardPasscode == official.passcode &&
          _lastCardAt != null &&
          DateTime.now().difference(_lastCardAt!).inSeconds < 12) {
        if (mounted) {
          setState(() {
            _stage = _DetectorStage.duplicate;
            _statusText = 'YA REGISTRADA // ${official.nameEs.toUpperCase()}';
          });
        }
        return;
      }

      await DatabaseService.logCardPlay(
        room: room,
        card: official,
        source: 'scanner',
        confidence: idRes.confidence,
      );

      _lastCardPasscode = official.passcode;
      _lastCardAt = DateTime.now();
      await ForegroundScannerService.updateStatus(
        'Última: ${official.nameEs} (${room.name})',
      );

      if (mounted) {
        setState(() {
          _stage = _DetectorStage.logged;
          _statusText = 'REGISTRADA // ${official.nameEs.toUpperCase()}';
        });
      }
      DeviceService.feedbackSuccess();
    } catch (e) {
      if (mounted) {
        setState(() {
          _stage = _DetectorStage.error;
          _statusText = 'ERROR // $e';
        });
      }
      DeviceService.feedbackError();
    } finally {
      _analyzing = false;
      if (_room != null && _room!.status != 'finished') {
        await _startImageStreamSafe();
      }
      Future.delayed(const Duration(milliseconds: 950), () {
        if (mounted && !_analyzing && !_voiceBusy) {
          setState(() {
            _stage = _DetectorStage.idle;
            _lockProgress = 0;
            _statusText = _voiceOn
                ? 'LISTO // CÁMARA O VOZ ("INVOCO...", "ACTIVO...", "PASO")'
                : 'AUTO LISTO // ACERCÁ O APOYÁ SIGUIENTE CARTA';
          });
        }
      });
    }
  }

  Future<void> _toggleTorch() async {
    final ctrl = _cameraController;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    final next = !_torchOn;
    try {
      await ctrl.setFlashMode(next ? FlashMode.torch : FlashMode.off);
      setState(() => _torchOn = next);
    } catch (_) {
      // Torch unsupported
    }
  }

  Future<void> _confirmFinish() async {
    final room = _room;
    if (room == null) return;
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
          '¿Finalizar "${room.name}" desde el Asistente? Se guardará el historial completo para ambos jugadores.',
          style: TacticalTypography.body(size: 13, color: TacticalColors.steel),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text('CANCELAR',
                style: TacticalTypography.hud(color: TacticalColors.steel)),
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
        endedByRole: 'assistant',
        winner: winner,
        endReason: 'Finalizada por Asistente Android',
      );
    }
  }

  Color get _reticleColor {
    switch (_stage) {
      case _DetectorStage.logged:
        return TacticalColors.mint;
      case _DetectorStage.analyzing:
        return TacticalColors.gold;
      case _DetectorStage.stabilizing:
        return TacticalColors.cyan;
      case _DetectorStage.moving:
      case _DetectorStage.error:
        return TacticalColors.crimson;
      default:
        return TacticalColors.bone;
    }
  }

  @override
  Widget build(BuildContext context) {
    final room = _room;

    if (room != null && room.status == 'finished') {
      return Scaffold(
        body: TacticalBackdrop(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(
                    LucideIcons.circleCheck,
                    color: TacticalColors.mint,
                    size: 56,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'PARTIDA FINALIZADA',
                    style: TacticalTypography.display(size: 34),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'El escáner de "${room.name}" se detuvo automáticamente y todo quedó guardado.',
                    textAlign: TextAlign.center,
                    style: TacticalTypography.body(color: TacticalColors.steel),
                  ),
                  const SizedBox(height: 24),
                  TacticalButton(
                    label: 'VOLVER AL INICIO',
                    expanded: false,
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final recentCards = (room?.events ?? const <MatchEvent>[])
        .where((e) => e.kind == 'card' && e.card != null)
        .toList()
        .reversed
        .take(3)
        .toList();

    final activeTurnPlayer = room?.turnState.activeSlot == 'p1'
        ? room!.p1.displayName
        : room?.turnState.activeSlot == 'p2' && room?.p2 != null
            ? room!.p2!.displayName
            : 'TURNO LIBRE';

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          SafeArea(
            child: Column(
              children: [
                // Top HUD Bar
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: const BoxDecoration(
                    color: TacticalColors.slate,
                    border: Border(
                      bottom: BorderSide(color: TacticalColors.hairline),
                    ),
                  ),
                  child: Row(
                    children: [
                      IconButton(
                        onPressed: () => Navigator.of(context).pop(),
                        icon: const Icon(LucideIcons.arrowLeft, size: 20),
                        style: IconButton.styleFrom(
                          backgroundColor: TacticalColors.arena,
                          shape: const RoundedRectangleBorder(),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const HudTag(
                                  label: 'APK SCANNER',
                                  color: TacticalColors.mint,
                                  filled: true,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    (room?.name ?? 'CONECTANDO...').toUpperCase(),
                                    overflow: TextOverflow.ellipsis,
                                    style: TacticalTypography.display(size: 20),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'T${(room?.turnState.turnNumber ?? 1).toString().padLeft(2, '0')} // ${activeTurnPlayer.toUpperCase()} · FULL-FRAME',
                              overflow: TextOverflow.ellipsis,
                              style: TacticalTypography.mono(
                                size: 10,
                                color: TacticalColors.mint,
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: _soundOn
                            ? 'Sonido de escáner activado (tocar para silenciar)'
                            : 'Sonido silenciado (tocar para activar)',
                        onPressed: () async {
                          final next = !_soundOn;
                          await DeviceService.setSoundEnabled(next);
                          if (mounted) setState(() => _soundOn = next);
                          if (next) DeviceService.feedbackTurn();
                        },
                        icon: Icon(
                          _soundOn ? LucideIcons.volume2 : LucideIcons.volumeX,
                          size: 18,
                        ),
                        style: IconButton.styleFrom(
                          backgroundColor: _soundOn
                              ? TacticalColors.mint.withValues(alpha: 0.16)
                              : TacticalColors.arena,
                          foregroundColor: _soundOn
                              ? TacticalColors.mint
                              : TacticalColors.steel,
                          shape: const RoundedRectangleBorder(),
                        ),
                      ),
                      const SizedBox(width: 6),
                      IconButton(
                        tooltip: 'Modo Stealth OLED (pantalla negra sin pausar)',
                        onPressed: () => setState(() => _oledStealth = true),
                        icon: const Icon(LucideIcons.moon, size: 18),
                        style: IconButton.styleFrom(
                          backgroundColor: TacticalColors.arena,
                          foregroundColor: TacticalColors.gold,
                          shape: const RoundedRectangleBorder(),
                        ),
                      ),
                      const SizedBox(width: 6),
                      IconButton(
                        tooltip: 'Finalizar sala',
                        onPressed: _confirmFinish,
                        icon: const Icon(LucideIcons.flag, size: 18),
                        style: IconButton.styleFrom(
                          backgroundColor:
                              TacticalColors.crimson.withValues(alpha: 0.2),
                          foregroundColor: TacticalColors.crimson,
                          shape: const RoundedRectangleBorder(),
                        ),
                      ),
                    ],
                  ),
                ),

                // Camera Viewport + Wide Forgiving Reticle + Tap-to-Focus
                Expanded(
                  child: LayoutBuilder(
                    builder: (context, constraints) => GestureDetector(
                      onTapDown: (d) => _tapToFocus(d, constraints),
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          if (_cameraError != null)
                            Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Text(
                                  _cameraError!,
                                  textAlign: TextAlign.center,
                                  style: TacticalTypography.body(
                                      color: TacticalColors.crimson),
                                ),
                              ),
                            )
                          else if (!_cameraReady || _cameraController == null)
                            const Center(
                              child: CircularProgressIndicator(
                                color: TacticalColors.crimson,
                              ),
                            )
                          else
                            FittedBox(
                              fit: BoxFit.cover,
                              child: SizedBox(
                                width: _cameraController!
                                        .value.previewSize?.height ??
                                    720,
                                height: _cameraController!
                                        .value.previewSize?.width ??
                                    1280,
                                child: CameraPreview(_cameraController!),
                              ),
                            ),

                          // Wide, non-restrictive Tactical Frame (full frame is sent to Gemini!)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(18, 18, 18, 86),
                            child: CornerBracketFrame(
                              topLeftColor: _reticleColor,
                              topRightColor: _reticleColor,
                              bottomLeftColor: _reticleColor,
                              bottomRightColor: _reticleColor,
                              cornerSize: 28,
                              strokeWidth: 3,
                              child: Center(
                                child: _stage == _DetectorStage.analyzing
                                    ? const CircularProgressIndicator(
                                        color: TacticalColors.gold,
                                      )
                                    : Icon(
                                        LucideIcons.crosshair,
                                        size: 22,
                                        color: TacticalColors.bone
                                            .withValues(alpha: 0.28),
                                      ),
                              ),
                            ),
                          ),

                          // Bottom Viewport Telemetry + Lock Progress Bar + Zoom Pills
                          Positioned(
                            left: 16,
                            right: 16,
                            bottom: 12,
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                if (_maxZoom > 1.05 || _minZoom < 0.95)
                                  Padding(
                                    padding: const EdgeInsets.only(bottom: 8),
                                    child: Row(
                                      mainAxisAlignment: MainAxisAlignment.center,
                                      children: [
                                        if (_minZoom < 0.95)
                                          _ZoomPill(
                                            label: '0.6x',
                                            active: _currentZoom < 0.85,
                                            onTap: () => _setZoom(_minZoom),
                                          ),
                                        _ZoomPill(
                                          label: '1.0x',
                                          active: _currentZoom >= 0.85 &&
                                              _currentZoom <= 1.25,
                                          onTap: () => _setZoom(1.0),
                                        ),
                                        if (_maxZoom >= 1.5)
                                          _ZoomPill(
                                            label: '1.5x',
                                            active: _currentZoom > 1.25,
                                            onTap: () => _setZoom(1.5),
                                          ),
                                      ],
                                    ),
                                  ),
                                Container(
                                  width: double.infinity,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 8,
                                  ),
                                  decoration: BoxDecoration(
                                    color: TacticalColors.arena
                                        .withValues(alpha: 0.9),
                                    border: Border.all(
                                      color:
                                          _reticleColor.withValues(alpha: 0.65),
                                    ),
                                  ),
                                  child: Column(
                                    children: [
                                      Text(
                                        _statusText,
                                        textAlign: TextAlign.center,
                                        style: TacticalTypography.mono(
                                          size: 11,
                                          color: TacticalColors.bone,
                                        ),
                                      ),
                                      if (_stage == _DetectorStage.stabilizing &&
                                          _lockProgress > 0) ...[
                                        const SizedBox(height: 6),
                                        LinearProgressIndicator(
                                          value: _lockProgress,
                                          minHeight: 4,
                                          backgroundColor: TacticalColors.panel,
                                          color: TacticalColors.cyan,
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),

                // Bottom Control Deck
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: const BoxDecoration(
                    color: TacticalColors.slate,
                    border: Border(
                      top: BorderSide(color: TacticalColors.hairline),
                    ),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      // Live Voice Transcript Strip (tap to force-recover mic instantly!)
                      if (_voiceOn)
                        GestureDetector(
                          onTap: () {
                            _voiceService.forceRecover();
                            DeviceService.feedbackCapture();
                            setState(() {
                              _voiceHeardText = '';
                              _statusText = 'MICRÓFONO REINICIADO // ESCUCHANDO...';
                            });
                          },
                          child: Container(
                            width: double.infinity,
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 7,
                            ),
                            decoration: BoxDecoration(
                              color: TacticalColors.cyan.withValues(alpha: 0.12),
                              border: Border.all(
                                color: TacticalColors.cyan.withValues(alpha: 0.5),
                              ),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  _voiceListening
                                      ? LucideIcons.mic
                                      : LucideIcons.micOff,
                                  size: 14,
                                  color: TacticalColors.cyan,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    _voiceHeardText.isNotEmpty
                                        ? '“$_voiceHeardText”'
                                        : 'ESCUCHANDO // "INVOCO...", "ACTIVO..." O "PASO"',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TacticalTypography.mono(
                                      size: 10,
                                      color: TacticalColors.cyan,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  '↻',
                                  style: TacticalTypography.mono(
                                    size: 12,
                                    color: TacticalColors.cyan,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      Row(
                        children: [
                          Expanded(
                            child: TacticalButton(
                              label: _stage == _DetectorStage.analyzing
                                  ? 'ANALIZANDO...'
                                  : 'CAPTURAR',
                              icon: LucideIcons.camera,
                              loading: _stage == _DetectorStage.analyzing,
                              onPressed: () =>
                                  _captureAndIdentify(manualForce: true),
                            ),
                          ),
                          const SizedBox(width: 6),
                          OutlinedButton.icon(
                            onPressed: _toggleVoice,
                            style: OutlinedButton.styleFrom(
                              backgroundColor: _voiceOn
                                  ? TacticalColors.cyan.withValues(alpha: 0.18)
                                  : TacticalColors.arena,
                              side: BorderSide(
                                color: _voiceOn
                                    ? TacticalColors.cyan
                                    : TacticalColors.hairline,
                              ),
                              foregroundColor: _voiceOn
                                  ? TacticalColors.cyan
                                  : TacticalColors.steel,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 14,
                              ),
                            ),
                            icon: Icon(
                              _voiceOn ? LucideIcons.mic : LucideIcons.micOff,
                              size: 16,
                            ),
                            label: Text(_voiceOn ? 'VOZ ON' : 'VOZ'),
                          ),
                          const SizedBox(width: 6),
                          OutlinedButton.icon(
                            onPressed: () {
                              setState(() {
                                _autoScan = !_autoScan;
                                if (_autoScan) {
                                  _baselineGrid = null; // Re-arm immediately!
                                  _stillSince = null;
                                  _statusText = 'AUTO ON // ESCANEANDO...';
                                } else {
                                  _statusText = _voiceOn
                                      ? 'SOLO VOZ // DECÍ "INVOCO..." O "ACTIVO..."'
                                      : 'AUTO PAUSADO // USÁ CAPTURA MANUAL';
                                }
                              });
                            },
                            style: OutlinedButton.styleFrom(
                              backgroundColor: _autoScan
                                  ? TacticalColors.mint.withValues(alpha: 0.15)
                                  : TacticalColors.arena,
                              side: BorderSide(
                                color: _autoScan
                                    ? TacticalColors.mint
                                    : TacticalColors.hairline,
                              ),
                              foregroundColor: _autoScan
                                  ? TacticalColors.mint
                                  : TacticalColors.steel,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 14,
                              ),
                            ),
                            icon: Icon(
                              _autoScan ? LucideIcons.pause : LucideIcons.play,
                              size: 16,
                            ),
                            label: Text(_autoScan ? 'AUTO' : 'OFF'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            children: [
                              OutlinedButton.icon(
                                onPressed: _toggleTorch,
                                style: OutlinedButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 6,
                                  ),
                                  foregroundColor: _torchOn
                                      ? TacticalColors.gold
                                      : TacticalColors.bone,
                                  side: BorderSide(
                                    color: _torchOn
                                        ? TacticalColors.gold
                                        : TacticalColors.hairline,
                                  ),
                                ),
                                icon:
                                    const Icon(LucideIcons.flashlight, size: 14),
                                label: Text(
                                  _torchOn ? 'LUZ ON' : 'LUZ',
                                  style: TacticalTypography.mono(
                                    size: 10,
                                    color: _torchOn
                                        ? TacticalColors.gold
                                        : TacticalColors.bone,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 6),
                              OutlinedButton(
                                onPressed: () {
                                  _baselineGrid = null;
                                  _stillSince = null;
                                  setState(() => _statusText = 'RE-ARMADO // ESCANEANDO');
                                },
                                style: OutlinedButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 6,
                                  ),
                                ),
                                child: Text(
                                  'RE-ESCANEAR',
                                  style: TacticalTypography.mono(
                                    size: 10,
                                    color: TacticalColors.cyan,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          Row(
                            children: [
                              for (final s in ['low', 'medium', 'high'])
                                GestureDetector(
                                  onTap: () => setState(() => _sensitivity = s),
                                  child: Container(
                                    margin: const EdgeInsets.only(left: 4),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 5,
                                    ),
                                    color: _sensitivity == s
                                        ? TacticalColors.gold
                                        : TacticalColors.arena,
                                    child: Text(
                                      s == 'low'
                                          ? 'BAJA'
                                          : s == 'medium'
                                              ? 'MED'
                                              : 'ALTA',
                                      style: TacticalTypography.mono(
                                        size: 10,
                                        color: _sensitivity == s
                                            ? TacticalColors.arena
                                            : TacticalColors.steel,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ],
                      ),
                      if (recentCards.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        SizedBox(
                          height: 44,
                          child: ListView.separated(
                            scrollDirection: Axis.horizontal,
                            itemCount: recentCards.length,
                            separatorBuilder: (_, __) => const SizedBox(width: 8),
                            itemBuilder: (_, idx) {
                              final ev = recentCards[idx];
                              return Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: TacticalColors.arena,
                                  border: Border.all(
                                    color: TacticalColors.hairline,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Text(
                                      ev.card!.nameEs.toUpperCase(),
                                      style: TacticalTypography.hud(size: 11),
                                    ),
                                    Text(
                                      '${formatMatchMinute(ev.matchElapsedSec)} // T${ev.turnNumber}',
                                      style: TacticalTypography.mono(
                                        size: 9,
                                        color: TacticalColors.gold,
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            },
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),

          if (_oledStealth)
            Positioned.fill(
              child: GestureDetector(
                onTap: () => setState(() => _oledStealth = false),
                child: Container(
                  color: Colors.black,
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Container(
                        width: 12,
                        height: 12,
                        color: TacticalColors.mint,
                      ),
                      const SizedBox(height: 16),
                      Text(
                        _voiceOn
                            ? 'MODO STEALTH OLED // CÁMARA + VOZ ACTIVOS'
                            : 'MODO STEALTH OLED // ESCÁNER ACTIVO',
                        textAlign: TextAlign.center,
                        style: TacticalTypography.hud(
                          size: 13,
                          color: TacticalColors.steel,
                        ),
                      ),
                      if (_voiceOn && _voiceHeardText.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text(
                          '🎙 “$_voiceHeardText”',
                          textAlign: TextAlign.center,
                          style: TacticalTypography.mono(
                            size: 11,
                            color: TacticalColors.cyan.withValues(alpha: 0.8),
                          ),
                        ),
                      ],
                      const SizedBox(height: 8),
                      Text(
                        _statusText,
                        textAlign: TextAlign.center,
                        style: TacticalTypography.mono(
                          size: 11,
                          color: TacticalColors.steel.withValues(alpha: 0.65),
                        ),
                      ),
                      const SizedBox(height: 36),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          border: Border.all(color: TacticalColors.hairline),
                        ),
                        child: Text(
                          'TOCAR PARA VOLVER A LA MIRA',
                          style: TacticalTypography.mono(size: 10),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _ZoomPill extends StatelessWidget {
  const _ZoomPill({
    required this.label,
    required this.active,
    required this.onTap,
  });

  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 4),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: active
              ? TacticalColors.gold
              : TacticalColors.arena.withValues(alpha: 0.8),
          border: Border.all(
            color: active ? TacticalColors.gold : TacticalColors.hairline,
          ),
        ),
        child: Text(
          label,
          style: TacticalTypography.mono(
            size: 10,
            color: active ? TacticalColors.arena : TacticalColors.bone,
          ),
        ),
      ),
    );
  }
}
