import 'dart:io';
import 'dart:math';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

class DeviceService {
  static const _soundChannel = MethodChannel('com.trackingtcgcards.app/sound');
  static const _deviceIdKey = 'ttcg_flutter_device_id_v1';
  static const _lastGameIdKey = 'ttcg_flutter_last_game_id_v1';
  static const _lastGameModeKey = 'ttcg_flutter_last_game_mode_v1';
  static const _soundEnabledKey = 'ttcg_flutter_sound_enabled_v1';
  static const _voiceEnabledKey = 'ttcg_flutter_voice_enabled_v1';
  static const _safeChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  static bool _soundEnabled = true;

  static Future<bool> loadVoiceEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_voiceEnabledKey) ?? false;
  }

  static Future<void> setVoiceEnabled(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_voiceEnabledKey, enabled);
  }

  static Future<bool> loadSoundEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    _soundEnabled = prefs.getBool(_soundEnabledKey) ?? true;
    return _soundEnabled;
  }

  static Future<void> setSoundEnabled(bool enabled) async {
    _soundEnabled = enabled;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_soundEnabledKey, enabled);
  }

  static Future<void> _playNativeTone(String kind) async {
    if (!_soundEnabled) return;
    try {
      await _soundChannel.invokeMethod<void>('playTone', {'kind': kind});
    } catch (_) {
      try {
        await SystemSound.play(SystemSoundType.click);
      } catch (_) {}
    }
  }

  static Future<void> saveActiveSession(String gameId, String mode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_lastGameIdKey, gameId);
    await prefs.setString(_lastGameModeKey, mode);
  }

  static Future<({String gameId, String mode})?> loadActiveSession() async {
    final prefs = await SharedPreferences.getInstance();
    final id = prefs.getString(_lastGameIdKey);
    final mode = prefs.getString(_lastGameModeKey);
    if (id == null || id.isEmpty) return null;
    return (gameId: id, mode: mode ?? 'player');
  }

  static Future<void> clearActiveSession() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_lastGameIdKey);
    await prefs.remove(_lastGameModeKey);
  }

  static Future<String> getDeviceId() async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getString(_deviceIdKey);
    if (existing != null && existing.isNotEmpty) return existing;
    final rand = Random.secure();
    final suffix =
        List.generate(10, (_) => _safeChars[rand.nextInt(_safeChars.length)])
            .join();
    final created = 'apk-${DateTime.now().millisecondsSinceEpoch}-$suffix';
    await prefs.setString(_deviceIdKey, created);
    return created;
  }

  static String getPlatformTag() {
    if (Platform.isAndroid) return 'android';
    if (Platform.isIOS) return 'ios';
    return 'mobile';
  }

  static String getDeviceName() {
    if (Platform.isAndroid) return 'Android APK';
    if (Platform.isIOS) return 'iOS App';
    return 'Mobile App';
  }

  static String randomCode(int length) {
    final rand = Random.secure();
    return List.generate(
      length,
      (_) => _safeChars[rand.nextInt(_safeChars.length)],
    ).join();
  }

  static String generateFriendCode(String uid) {
    var hash = 0;
    for (var i = 0; i < uid.length; i++) {
      hash = ((hash * 31) + uid.codeUnitAt(i)) & 0xFFFFFFFF;
    }
    final buf = StringBuffer('TCG-');
    for (var i = 0; i < 4; i++) {
      buf.write(_safeChars[hash % _safeChars.length]);
      hash = hash ~/ _safeChars.length;
    }
    return buf.toString();
  }

  static Future<void> feedbackCapture() async {
    await HapticFeedback.lightImpact();
    await _playNativeTone('capture');
  }

  static Future<void> feedbackSuccess() async {
    await HapticFeedback.heavyImpact();
    await _playNativeTone('success');
    await Future<void>.delayed(const Duration(milliseconds: 90));
    await HapticFeedback.mediumImpact();
  }

  static Future<void> feedbackTurn() async {
    await HapticFeedback.mediumImpact();
    await _playNativeTone('turn');
  }

  static Future<void> feedbackError() async {
    await HapticFeedback.vibrate();
    await _playNativeTone('error');
  }
}

String formatSeconds(int totalSec) {
  final safe = totalSec < 0 ? 0 : totalSec;
  final hrs = safe ~/ 3600;
  final mins = (safe % 3600) ~/ 60;
  final secs = safe % 60;
  final mm = mins.toString().padLeft(2, '0');
  final ss = secs.toString().padLeft(2, '0');
  return hrs > 0 ? '$hrs:$mm:$ss' : '$mm:$ss';
}

String formatMatchMinute(int totalSec) {
  final safe = totalSec < 0 ? 0 : totalSec;
  final mins = safe ~/ 60;
  final secs = safe % 60;
  return '${mins}m ${secs.toString().padLeft(2, '0')}s';
}

String formatMsClock(int ms) => formatSeconds((ms < 0 ? 0 : ms) ~/ 1000);
