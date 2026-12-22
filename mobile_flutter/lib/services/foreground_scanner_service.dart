import 'dart:io';
import 'dart:ui';
import 'package:flutter_foreground_task/flutter_foreground_task.dart';
import '../models/tcg_models.dart';

@pragma('vm:entry-point')
void _scannerForegroundEntrypoint() {
  FlutterForegroundTask.setTaskHandler(_AssistantKeepAliveHandler());
}

class _AssistantKeepAliveHandler extends TaskHandler {
  @override
  Future<void> onStart(DateTime timestamp, TaskStarter starter) async {}

  @override
  void onRepeatEvent(DateTime timestamp) {
    FlutterForegroundTask.sendDataToMain({'tick': timestamp.millisecondsSinceEpoch});
  }

  @override
  Future<void> onDestroy(DateTime timestamp, bool isTimeout) async {}
}

class ForegroundScannerService {
  static const NotificationIcon _notifIcon = NotificationIcon(
    metaDataName: 'com.trackingtcgcards.app.notification_icon',
    backgroundColor: Color(0xFFFF4655),
  );

  static void init() {
    FlutterForegroundTask.init(
      androidNotificationOptions: AndroidNotificationOptions(
        channelId: 'tracking_tcg_scanner',
        channelName: 'Tracking TCG En Vivo',
        channelDescription:
            'Mantiene activo el escáner y muestra el marcador LP en vivo en la barra de notificaciones.',
        channelImportance: NotificationChannelImportance.LOW,
        priority: NotificationPriority.LOW,
        onlyAlertOnce: true,
      ),
      iosNotificationOptions: const IOSNotificationOptions(
        showNotification: false,
        playSound: false,
      ),
      foregroundTaskOptions: ForegroundTaskOptions(
        eventAction: ForegroundTaskEventAction.repeat(10000),
        autoRunOnBoot: false,
        allowWakeLock: true,
        allowWifiLock: true,
      ),
    );
  }

  static Future<void> requestPermissionsIfNeeded() async {
    if (!Platform.isAndroid) return;
    final notifPerm =
        await FlutterForegroundTask.checkNotificationPermission();
    if (notifPerm != NotificationPermission.granted) {
      await FlutterForegroundTask.requestNotificationPermission();
    }
    if (!await FlutterForegroundTask.isIgnoringBatteryOptimizations) {
      await FlutterForegroundTask.requestIgnoreBatteryOptimization();
    }
  }

  static Future<void> start(String roomName) async {
    if (!Platform.isAndroid) return;
    await requestPermissionsIfNeeded();
    if (await FlutterForegroundTask.isRunningService) {
      await FlutterForegroundTask.updateService(
        notificationTitle: 'TRACKING TCG // ASISTENTE ACTIVO',
        notificationText: 'Escaneando sala: $roomName',
        notificationIcon: _notifIcon,
      );
      return;
    }
    await FlutterForegroundTask.startService(
      serviceId: 707,
      serviceTypes: [
        ForegroundServiceTypes.camera,
        ForegroundServiceTypes.dataSync,
      ],
      notificationTitle: 'TRACKING TCG // ASISTENTE ACTIVO',
      notificationText: 'Escaneando sala: $roomName',
      notificationIcon: _notifIcon,
      callback: _scannerForegroundEntrypoint,
    );
  }

  static String _formatScoreBanner(GameRoom room) {
    final tcg = getTcgConfig(room.tcg);
    final p1 = '${room.p1.displayName.split(' ').first}: ${room.p1.score} ${tcg.scoreLabel}';
    final p2 = room.p2 != null
        ? ' vs ${room.p2!.displayName.split(' ').first}: ${room.p2!.score} ${tcg.scoreLabel}'
        : ' (Modo Solo)';
    final lastCard = room.events
        .where((e) => e.kind == 'card' && e.card != null)
        .lastOrNull
        ?.card
        ?.nameEs;
    return lastCard != null ? '$p1$p2 · Última: $lastCard' : '$p1$p2';
  }

  static Future<void> startOrUpdateMatchLiveNotification(GameRoom room) async {
    if (!Platform.isAndroid) return;
    final turn = room.turnState.turnNumber > 0 ? 'T${room.turnState.turnNumber}' : 'LOBBY';
    final title = 'TRACKING TCG // ${room.name.toUpperCase()} ($turn)';
    final body = _formatScoreBanner(room);

    if (await FlutterForegroundTask.isRunningService) {
      await FlutterForegroundTask.updateService(
        notificationTitle: title,
        notificationText: body,
        notificationIcon: _notifIcon,
      );
      return;
    }
    await requestPermissionsIfNeeded();
    await FlutterForegroundTask.startService(
      serviceId: 707,
      serviceTypes: [ForegroundServiceTypes.dataSync],
      notificationTitle: title,
      notificationText: body,
      notificationIcon: _notifIcon,
      callback: _scannerForegroundEntrypoint,
    );
  }

  static Future<void> updateStatus(String text) async {
    if (!Platform.isAndroid) return;
    if (await FlutterForegroundTask.isRunningService) {
      await FlutterForegroundTask.updateService(notificationText: text);
    }
  }

  static Future<void> stop() async {
    if (!Platform.isAndroid) return;
    if (await FlutterForegroundTask.isRunningService) {
      await FlutterForegroundTask.stopService();
    }
  }
}
