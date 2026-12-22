import QRCode from 'qrcode';
import { PUBLIC_APP_URL } from './firebase';

export function buildJoinRoomUrl(roomCode: string): string {
  const base = PUBLIC_APP_URL.replace(/\/$/, '');
  return `${base}/?join=${encodeURIComponent(roomCode.toUpperCase())}`;
}

export function buildPairAssistantUrl(gameId: string, token: string): string {
  const base = PUBLIC_APP_URL.replace(/\/$/, '');
  return `${base}/?pair=${encodeURIComponent(gameId)}&token=${encodeURIComponent(token)}`;
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#090b12',
      light: '#ffffff',
    },
  });
}

export type ParsedQrAction =
  | { type: 'join'; roomCode: string }
  | { type: 'pair'; gameId: string; token: string }
  | null;

export function parseQrPayload(raw: string): ParsedQrAction {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const pairGame = url.searchParams.get('pair');
    const pairToken = url.searchParams.get('token');
    if (pairGame && pairToken) {
      return { type: 'pair', gameId: pairGame, token: pairToken };
    }
    const joinCode = url.searchParams.get('join');
    if (joinCode) {
      return { type: 'join', roomCode: joinCode.trim().toUpperCase() };
    }
  } catch {
    // Not a full URL — check if raw 6-char code
  }

  const cleaned = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 6) {
    return { type: 'join', roomCode: cleaned };
  }

  return null;
}
