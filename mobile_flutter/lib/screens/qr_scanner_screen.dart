import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../services/database_service.dart';
import '../services/device_service.dart';
import '../theme/tactical_theme.dart';
import '../widgets/tactical_widgets.dart';

class QrScannerScreen extends StatefulWidget {
  const QrScannerScreen({super.key});

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
  );
  bool _handled = false;
  bool _torchOn = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _onDetect(BarcodeCapture capture) {
    if (_handled) return;
    for (final barcode in capture.barcodes) {
      final raw = barcode.rawValue;
      if (raw == null) continue;
      final parsed = DatabaseService.parseQrPayload(raw);
      if (parsed != null) {
        _handled = true;
        DeviceService.feedbackSuccess();
        Navigator.of(context).pop(parsed);
        return;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        title: Text(
          'ESCANEAR QR // SALA O ASISTENTE',
          style: TacticalTypography.hud(size: 13),
        ),
        actions: [
          IconButton(
            onPressed: () {
              _controller.toggleTorch();
              setState(() => _torchOn = !_torchOn);
            },
            icon: Icon(
              _torchOn ? LucideIcons.flashlightOff : LucideIcons.flashlight,
              color: _torchOn ? TacticalColors.gold : TacticalColors.bone,
            ),
          ),
        ],
      ),
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(
            controller: _controller,
            onDetect: _onDetect,
          ),
          Center(
            child: CornerBracketFrame(
              topLeftColor: TacticalColors.cyan,
              topRightColor: TacticalColors.cyan,
              bottomLeftColor: TacticalColors.mint,
              bottomRightColor: TacticalColors.mint,
              cornerSize: 28,
              strokeWidth: 3,
              child: const SizedBox(width: 240, height: 240),
            ),
          ),
          Positioned(
            left: 20,
            right: 20,
            bottom: 36,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: BoxDecoration(
                color: TacticalColors.arena.withValues(alpha: 0.9),
                border: Border.all(color: TacticalColors.cyan.withValues(alpha: 0.5)),
              ),
              child: Text(
                'Apuntá al QR del Host en trackingtcgcards.web.app para vincularte como Asistente o unirte como Jugador 2.',
                textAlign: TextAlign.center,
                style: TacticalTypography.body(size: 12),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
