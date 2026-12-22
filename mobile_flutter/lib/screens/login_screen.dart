import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../theme/tactical_theme.dart';
import '../widgets/tactical_widgets.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  bool _loading = false;
  String? _error;

  Future<void> _signInWithGoogle() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final googleSignIn = GoogleSignIn(scopes: const ['email', 'profile']);
      final account = await googleSignIn.signIn();
      if (account == null) {
        if (mounted) setState(() => _loading = false);
        return;
      }
      final authData = await account.authentication;
      final cred = GoogleAuthProvider.credential(
        accessToken: authData.accessToken,
        idToken: authData.idToken,
      );
      await FirebaseAuth.instance.signInWithCredential(cred);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'No se pudo iniciar sesión con Google: $e';
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: TacticalBackdrop(
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: CornerBracketFrame(
                  cornerSize: 20,
                  child: TacticalSurface(
                    chamfer: true,
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              '00 // MOBILE ASSISTANT',
                              style: TacticalTypography.mono(
                                size: 10,
                                color: TacticalColors.crimson,
                              ),
                            ),
                            Row(
                              children: [
                                Container(
                                  width: 6,
                                  height: 6,
                                  color: TacticalColors.mint,
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  'ONLINE',
                                  style: TacticalTypography.mono(
                                    size: 10,
                                    color: TacticalColors.mint,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                        const Divider(height: 24),
                        Container(
                          width: 64,
                          height: 64,
                          decoration: ShapeDecoration(
                            color: TacticalColors.crimson.withValues(alpha: 0.14),
                            shape: TacticalShapes.chamfer(10).copyWith(
                              side: BorderSide(
                                color: TacticalColors.crimson.withValues(alpha: 0.7),
                              ),
                            ),
                          ),
                          child: const Icon(
                            LucideIcons.crosshair,
                            color: TacticalColors.crimson,
                            size: 32,
                          ),
                        ),
                        const SizedBox(height: 16),
                        RichText(
                          textAlign: TextAlign.center,
                          text: TextSpan(
                            style: TacticalTypography.display(size: 38),
                            children: const [
                              TextSpan(text: 'TRACKING '),
                              TextSpan(
                                text: 'TCG ',
                                style: TextStyle(color: TacticalColors.crimson),
                              ),
                              TextSpan(text: 'CARDS'),
                            ],
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'TACTICAL ARENA HUD · ANDROID SCANNER',
                          textAlign: TextAlign.center,
                          style: TacticalTypography.hud(
                            size: 11,
                            color: TacticalColors.steel,
                            letterSpacing: 1.8,
                          ),
                        ),
                        const SizedBox(height: 22),
                        _FeatureRow(
                          icon: LucideIcons.camera,
                          color: TacticalColors.mint,
                          title: 'ESCÁNER NATIVO EN SEGUNDO PLANO',
                          desc: 'Foreground Service + Modo Stealth OLED para duelos largos.',
                        ),
                        const SizedBox(height: 8),
                        _FeatureRow(
                          icon: LucideIcons.qrCode,
                          color: TacticalColors.cyan,
                          title: 'VINCULACIÓN QR EN 1 TOQUE',
                          desc: 'Escaneá el QR de la Web App (misma cuenta u otra).',
                        ),
                        const SizedBox(height: 8),
                        _FeatureRow(
                          icon: LucideIcons.gavel,
                          color: TacticalColors.gold,
                          title: 'SINCRONIZADO CON FIREBASE + GEMINI',
                          desc: 'Envía cada carta, explicación y LP al instante.',
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 16),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: TacticalColors.crimson.withValues(alpha: 0.14),
                              border: const Border(
                                left: BorderSide(
                                  color: TacticalColors.crimson,
                                  width: 2.5,
                                ),
                              ),
                            ),
                            child: Text(
                              _error!,
                              style: TacticalTypography.body(size: 12),
                            ),
                          ),
                        ],
                        const SizedBox(height: 22),
                        TacticalButton(
                          label: _loading
                              ? 'CONECTANDO...'
                              : 'INGRESAR CON GOOGLE',
                          icon: LucideIcons.logIn,
                          loading: _loading,
                          onPressed: _signInWithGoogle,
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'Podés iniciar con la misma cuenta del Host o con otra cuenta Google.',
                          textAlign: TextAlign.center,
                          style: TacticalTypography.body(
                            size: 11,
                            color: TacticalColors.steel,
                          ),
                        ),
                      ],
                    ),
                  ),
                ).animate().fadeIn(duration: 300.ms).slideY(begin: 0.04, end: 0),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _FeatureRow extends StatelessWidget {
  const _FeatureRow({
    required this.icon,
    required this.color,
    required this.title,
    required this.desc,
  });

  final IconData icon;
  final Color color;
  final String title;
  final String desc;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: TacticalColors.panel.withValues(alpha: 0.85),
        border: Border.all(color: TacticalColors.hairline),
      ),
      child: Row(
        children: [
          Icon(icon, color: color, size: 19),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TacticalTypography.hud(
                    size: 11,
                    color: TacticalColors.bone,
                  ),
                ),
                Text(
                  desc,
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
    );
  }
}
