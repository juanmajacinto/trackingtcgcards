import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Tactical Arena HUD (Valorant / Riot Esports Aesthetic)
/// Unified design tokens matching the Web App 1-to-1.
class TacticalColors {
  static const Color arena = Color(0xFF0A1017);
  static const Color slate = Color(0xFF0F1923);
  static const Color panel = Color(0xFF16222E);
  static const Color bone = Color(0xFFECE8E1);
  static const Color steel = Color(0xFF8B9BB4);
  static const Color crimson = Color(0xFFFF4655); // Primary CTA / -LP Damage / Loss
  static const Color cobalt = Color(0xFF3B82F6); // P1 Accent / Border
  static const Color cobaltDeep = Color(0xFF1D4ED8); // P1 Deep Royal Blue Badge
  static const Color cobaltLight = Color(0xFF93C5FD); // P1 Readable Label
  static const Color cyan = Color(0xFF00D1FF); // P2 / Official Data / QR
  static const Color mint = Color(0xFF10F5B8); // Active Turn / Scanner OK / +LP Heal / Win
  static const Color gold = Color(0xFFF5B731); // Turn Badge / Judge AI / TCG Prestige
  static const Color hairline = Color(0x24ECE8E1); // 14% bone hairline
}

class TacticalShapes {
  static BeveledRectangleBorder chamfer([double cut = 10]) =>
      BeveledRectangleBorder(
        borderRadius: BorderRadius.only(
          topRight: Radius.circular(cut),
          bottomLeft: Radius.circular(cut),
        ),
      );

  static BeveledRectangleBorder chamferAll([double cut = 8]) =>
      BeveledRectangleBorder(borderRadius: BorderRadius.circular(cut));
}

class TacticalTypography {
  static TextStyle display({
    double size = 28,
    Color color = TacticalColors.bone,
    FontWeight weight = FontWeight.w900,
    double letterSpacing = 1.0,
    double? height,
  }) =>
      GoogleFonts.barlowCondensed(
        fontSize: size,
        fontWeight: weight,
        color: color,
        letterSpacing: letterSpacing,
        height: height,
        fontFeatures: const [FontFeature.tabularFigures()],
      );

  static TextStyle hud({
    double size = 13,
    Color color = TacticalColors.bone,
    FontWeight weight = FontWeight.w700,
    double letterSpacing = 1.1,
  }) =>
      GoogleFonts.chakraPetch(
        fontSize: size,
        fontWeight: weight,
        color: color,
        letterSpacing: letterSpacing,
      );

  static TextStyle body({
    double size = 13,
    Color color = TacticalColors.bone,
    FontWeight weight = FontWeight.w400,
    double? height,
  }) =>
      GoogleFonts.inter(
        fontSize: size,
        fontWeight: weight,
        color: color,
        height: height ?? 1.45,
      );

  static TextStyle mono({
    double size = 11,
    Color color = TacticalColors.steel,
    FontWeight weight = FontWeight.w700,
    double letterSpacing = 1.2,
  }) =>
      GoogleFonts.jetBrainsMono(
        fontSize: size,
        fontWeight: weight,
        color: color,
        letterSpacing: letterSpacing,
        fontFeatures: const [FontFeature.tabularFigures()],
      );
}

ThemeData buildTacticalTheme() {
  final base = ThemeData.dark(useMaterial3: true);
  return base.copyWith(
    scaffoldBackgroundColor: TacticalColors.arena,
    colorScheme: const ColorScheme.dark(
      surface: TacticalColors.slate,
      primary: TacticalColors.crimson,
      secondary: TacticalColors.cyan,
      tertiary: TacticalColors.mint,
      error: TacticalColors.crimson,
      onPrimary: TacticalColors.bone,
      onSecondary: TacticalColors.arena,
      onSurface: TacticalColors.bone,
    ),
    textTheme: GoogleFonts.interTextTheme(base.textTheme).apply(
      bodyColor: TacticalColors.bone,
      displayColor: TacticalColors.bone,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: TacticalColors.slate,
      foregroundColor: TacticalColors.bone,
      elevation: 0,
      surfaceTintColor: Colors.transparent,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: TacticalColors.arena,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      border: const OutlineInputBorder(
        borderRadius: BorderRadius.zero,
        borderSide: BorderSide(color: TacticalColors.hairline),
      ),
      enabledBorder: const OutlineInputBorder(
        borderRadius: BorderRadius.zero,
        borderSide: BorderSide(color: TacticalColors.hairline),
      ),
      focusedBorder: const OutlineInputBorder(
        borderRadius: BorderRadius.zero,
        borderSide: BorderSide(color: TacticalColors.crimson, width: 1.5),
      ),
      hintStyle: TacticalTypography.body(
        size: 13,
        color: TacticalColors.steel.withValues(alpha: 0.65),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: TacticalColors.crimson,
        foregroundColor: TacticalColors.bone,
        shape: TacticalShapes.chamfer(8),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
        textStyle: TacticalTypography.hud(size: 13),
        elevation: 0,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: TacticalColors.bone,
        side: const BorderSide(color: TacticalColors.hairline),
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        textStyle: TacticalTypography.hud(size: 12),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: TacticalColors.slate,
      shape: TacticalShapes.chamfer(12),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: TacticalColors.slate,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.zero),
    ),
    dividerColor: TacticalColors.hairline,
  );
}
