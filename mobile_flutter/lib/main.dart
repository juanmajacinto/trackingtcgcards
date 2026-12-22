import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_foreground_task/flutter_foreground_task.dart';
import 'models/tcg_models.dart';
import 'screens/dashboard_screen.dart';
import 'screens/login_screen.dart';
import 'services/database_service.dart';
import 'services/foreground_scanner_service.dart';
import 'theme/tactical_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: TacticalColors.arena,
    ),
  );
  FlutterForegroundTask.initCommunicationPort();
  ForegroundScannerService.init();
  await Firebase.initializeApp();

  // Official Firebase App Check (required by Firebase AI Logic).
  // Local test builds pass --dart-define=APP_CHECK_DEBUG_TOKEN=<UUID> from .env.local;
  // Store release builds automatically use Play Integrity / App Attest.
  const debugToken = String.fromEnvironment('APP_CHECK_DEBUG_TOKEN');
  await FirebaseAppCheck.instance.activate(
    providerAndroid: debugToken.isNotEmpty
        ? const AndroidDebugProvider(debugToken: debugToken)
        : const AndroidPlayIntegrityProvider(),
    providerApple: debugToken.isNotEmpty
        ? const AppleDebugProvider(debugToken: debugToken)
        : const AppleAppAttestWithDeviceCheckFallbackProvider(),
  );

  runApp(const TrackingTcgApp());
}

class TrackingTcgApp extends StatelessWidget {
  const TrackingTcgApp({super.key});

  @override
  Widget build(BuildContext context) {
    return WithForegroundTask(
      child: MaterialApp(
        title: 'Tracking TCG Cards',
        debugShowCheckedModeBanner: false,
        theme: buildTacticalTheme(),
        home: const _AuthGate(),
      ),
    );
  }
}

class _AuthGate extends StatefulWidget {
  const _AuthGate();

  @override
  State<_AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<_AuthGate> {
  UserProfile? _profile;
  String? _syncedUid;
  String? _syncError;

  Future<void> _ensureSynced(User user) async {
    if (_syncedUid == user.uid && _profile != null) return;
    _syncedUid = user.uid;
    try {
      final p = await DatabaseService.syncUserProfile(user);
      if (mounted) {
        setState(() {
          _profile = p;
          _syncError = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _syncError = e.toString());
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const Scaffold(
            body: Center(
              child: CircularProgressIndicator(color: TacticalColors.crimson),
            ),
          );
        }

        final user = snap.data;
        if (user == null) {
          _profile = null;
          _syncedUid = null;
          return const LoginScreen();
        }

        if (_syncedUid != user.uid) {
          Future.microtask(() => _ensureSynced(user));
        }

        if (_syncError != null) {
          return Scaffold(
            body: Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'ERROR DE SINCRONIZACIÓN',
                      style: TacticalTypography.display(
                        size: 26,
                        color: TacticalColors.crimson,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(_syncError!, textAlign: TextAlign.center),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: () {
                        setState(() {
                          _syncedUid = null;
                          _syncError = null;
                        });
                      },
                      child: const Text('REINTENTAR'),
                    ),
                  ],
                ),
              ),
            ),
          );
        }

        if (_profile == null) {
          return Scaffold(
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const CircularProgressIndicator(color: TacticalColors.crimson),
                  const SizedBox(height: 14),
                  Text(
                    'SINCRONIZANDO ARENA HUD...',
                    style: TacticalTypography.mono(size: 11),
                  ),
                ],
              ),
            ),
          );
        }

        return DashboardScreen(profile: _profile!);
      },
    );
  }
}
