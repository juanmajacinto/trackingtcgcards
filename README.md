# Tracking TCG Cards — Tactical Arena HUD

Plataforma multi-dispositivo (**Web App React/Vite** + **App Móvil Flutter para Android/iOS**) diseñada con estética **Tactical Arena HUD (estilo Valorant / Riot Esports)** para partidas físicas de TCG (iniciando con **Yu-Gi-Oh!**, preparada multi-TCG para Pokémon, Magic y One Piece).

## Arquitectura de 3 Celulares
- **Celular 1 (Host / P1 — Azul Oscuro `#1D4ED8` / `#3B82F6`)** y **Celular 2 (P2 — Cian `#00D1FF`)**: Web App en https://trackingtcgcards.web.app (o App Flutter) con Timeline en vivo por turnos diferenciado por color de jugador, filtros rápidos, reloj estilo ajedrez (**"¡ES MI TURNO!"**), marcador de LP siempre activo (`+LP` Verde `#10F5B8` / `-LP` Rojo `#FF4655`, fin automático al llegar a `0 LP`), carga manual, **Juez IA** sincronizado, historial Win/Loss y panel **STATS**.
- **Celular 3 (Asistente / Escáner — Menta `#10F5B8`)**: App nativa **Flutter Android APK** (`mobile_flutter/`) con cámara nativa full-frame, zoom `0.6x/1.0x/1.5x`, tap-to-focus, detección local en plano Y (cero costo de API en espera), sintetizador nativo de sonido táctico (`AudioTrack`) + botón mute, **Android Foreground Service** (Score/LP en vivo en la barra de notificaciones), Wakelock, linterna, **Modo Stealth OLED** y vinculación por QR en 1 toque.

## Infraestructura y Seguridad (100% Free Tier — Firebase Spark)
- **Proyecto Firebase:** `trackingtcgcards-07`
- **Web Hosting:** https://trackingtcgcards.web.app
- **Realtime Database (`database.rules.json`):** salas privadas (`/games/$gameId` accesible únicamente por P1, P2, Asistente o invitados verificados por `roomCode`/`pairingToken` en servidor), historial y estadísticas estrictamente privadas por usuario (`/userGames/$uid`, `/userStats/$uid`) + caché compartida de cartas (`cardCache/yugioh/{passcode}`).
- **Firebase App Check:** Play Integrity (Android) + Google Cloud Fraud Defense / reCAPTCHA Enterprise (Web).
- **Google Auth + Firebase AI Logic:** `gemini-3.5-flash-lite` (visión y explicación rápida en contexto) + `gemini-4-hydrogen` (Juez IA PSCT/cadenas) + **YGOPRODeck API v7**.

## Comandos

### Web App (raíz)
1. Copiá `.env.example` a `.env.local` y completá las claves del proyecto Firebase + Site Key de Fraud Defense.
```powershell
npm install
npm run dev
npm run build
npm run deploy
```

### App Móvil Flutter (`mobile_flutter/`)
```powershell
cd mobile_flutter
flutter pub get
flutter analyze
flutter test
# Build local con token de depuración de App Check (guardado solo en .env.local, nunca commiteado):
flutter build apk --release --dart-define="APP_CHECK_DEBUG_TOKEN=<TU_DEBUG_TOKEN>"
# Build de producción (Play Integrity):
flutter build apk --release
```
