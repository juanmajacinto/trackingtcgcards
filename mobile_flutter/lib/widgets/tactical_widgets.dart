import 'package:flutter/material.dart';
import '../theme/tactical_theme.dart';

/// Tactical HUD surface card with optional colored left accent rail & chamfer cut.
class TacticalSurface extends StatelessWidget {
  const TacticalSurface({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(14),
    this.leftAccentColor,
    this.leftAccentWidth = 2.5,
    this.borderColor,
    this.backgroundColor,
    this.gradient,
    this.chamfer = false,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? leftAccentColor;
  final double leftAccentWidth;
  final Color? borderColor;
  final Color? backgroundColor;
  final Gradient? gradient;
  final bool chamfer;

  @override
  Widget build(BuildContext context) {
    final bg = backgroundColor ?? TacticalColors.slate.withValues(alpha: 0.94);
    final border = borderColor ?? TacticalColors.hairline;

    if (chamfer) {
      return Material(
        color: bg,
        shape: TacticalShapes.chamfer(12).copyWith(
          side: BorderSide(color: border),
        ),
        clipBehavior: Clip.antiAlias,
        child: Padding(padding: padding, child: child),
      );
    }

    return Container(
      decoration: BoxDecoration(
        color: gradient == null ? bg : null,
        gradient: gradient,
        border: Border(
          top: BorderSide(color: border),
          right: BorderSide(color: border),
          bottom: BorderSide(color: border),
          left: BorderSide(
            color: leftAccentColor ?? border,
            width: leftAccentColor != null ? leftAccentWidth : 1,
          ),
        ),
      ),
      padding: padding,
      child: child,
    );
  }
}

/// Valorant-style targeting corner brackets (⌜ ⌝ ⌞ ⌟)
class CornerBracketFrame extends StatelessWidget {
  const CornerBracketFrame({
    super.key,
    required this.child,
    this.topLeftColor = TacticalColors.crimson,
    this.topRightColor = TacticalColors.bone,
    this.bottomLeftColor = TacticalColors.bone,
    this.bottomRightColor = TacticalColors.mint,
    this.cornerSize = 18,
    this.strokeWidth = 2.5,
  });

  final Widget child;
  final Color topLeftColor;
  final Color topRightColor;
  final Color bottomLeftColor;
  final Color bottomRightColor;
  final double cornerSize;
  final double strokeWidth;

  @override
  Widget build(BuildContext context) {
    return CustomPaint(
      foregroundPainter: _BracketPainter(
        topLeftColor: topLeftColor,
        topRightColor: topRightColor,
        bottomLeftColor: bottomLeftColor,
        bottomRightColor: bottomRightColor,
        cornerSize: cornerSize,
        strokeWidth: strokeWidth,
      ),
      child: child,
    );
  }
}

class _BracketPainter extends CustomPainter {
  _BracketPainter({
    required this.topLeftColor,
    required this.topRightColor,
    required this.bottomLeftColor,
    required this.bottomRightColor,
    required this.cornerSize,
    required this.strokeWidth,
  });

  final Color topLeftColor;
  final Color topRightColor;
  final Color bottomLeftColor;
  final Color bottomRightColor;
  final double cornerSize;
  final double strokeWidth;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..strokeCap = StrokeCap.square;

    // Top-left
    p.color = topLeftColor;
    canvas.drawPath(
      Path()
        ..moveTo(0, cornerSize)
        ..lineTo(0, 0)
        ..lineTo(cornerSize, 0),
      p,
    );

    // Top-right
    p.color = topRightColor;
    canvas.drawPath(
      Path()
        ..moveTo(size.width - cornerSize, 0)
        ..lineTo(size.width, 0)
        ..lineTo(size.width, cornerSize),
      p,
    );

    // Bottom-left
    p.color = bottomLeftColor;
    canvas.drawPath(
      Path()
        ..moveTo(0, size.height - cornerSize)
        ..lineTo(0, size.height)
        ..lineTo(cornerSize, size.height),
      p,
    );

    // Bottom-right
    p.color = bottomRightColor;
    canvas.drawPath(
      Path()
        ..moveTo(size.width - cornerSize, size.height)
        ..lineTo(size.width, size.height)
        ..lineTo(size.width, size.height - cornerSize),
      p,
    );
  }

  @override
  bool shouldRepaint(covariant _BracketPainter oldDelegate) =>
      oldDelegate.topLeftColor != topLeftColor ||
      oldDelegate.topRightColor != topRightColor ||
      oldDelegate.bottomLeftColor != bottomLeftColor ||
      oldDelegate.bottomRightColor != bottomRightColor;
}

class HudTag extends StatelessWidget {
  const HudTag({
    super.key,
    required this.label,
    required this.color,
    this.filled = false,
  });

  final String label;
  final Color color;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: filled ? color : color.withValues(alpha: 0.16),
        border: filled ? null : Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Text(
        label.toUpperCase(),
        style: TacticalTypography.mono(
          size: 10,
          color: filled ? TacticalColors.arena : color,
          weight: FontWeight.w700,
          letterSpacing: 1.0,
        ),
      ),
    );
  }
}

class TacticalButton extends StatelessWidget {
  const TacticalButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.color = TacticalColors.crimson,
    this.textColor = TacticalColors.bone,
    this.loading = false,
    this.expanded = true,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final Color color;
  final Color textColor;
  final bool loading;
  final bool expanded;

  @override
  Widget build(BuildContext context) {
    final btn = ElevatedButton(
      onPressed: loading ? null : onPressed,
      style: ElevatedButton.styleFrom(
        backgroundColor: color,
        foregroundColor: textColor,
        disabledBackgroundColor: color.withValues(alpha: 0.35),
        shape: TacticalShapes.chamfer(9),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      ),
      child: loading
          ? SizedBox(
              height: 18,
              width: 18,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: textColor,
              ),
            )
          : Row(
              mainAxisSize: expanded ? MainAxisSize.max : MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 17, color: textColor),
                  const SizedBox(width: 8),
                ],
                Flexible(
                  child: Text(
                    label.toUpperCase(),
                    overflow: TextOverflow.ellipsis,
                    style: TacticalTypography.hud(
                      size: 13,
                      color: textColor,
                      weight: FontWeight.w700,
                      letterSpacing: 1.3,
                    ),
                  ),
                ),
              ],
            ),
    );

    return expanded ? SizedBox(width: double.infinity, child: btn) : btn;
  }
}

/// Subtle grid backdrop matching the Web Tactical Arena HUD.
class TacticalBackdrop extends StatelessWidget {
  const TacticalBackdrop({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(
        color: TacticalColors.arena,
        gradient: RadialGradient(
          center: Alignment(-0.85, -0.95),
          radius: 1.1,
          colors: [
            Color(0x24FF4655),
            Color(0xFF0A1017),
          ],
        ),
      ),
      child: child,
    );
  }
}
