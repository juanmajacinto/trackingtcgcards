export type TcgId = 'yugioh' | 'pokemon' | 'magic' | 'onepiece';

export interface TcgConfig {
  id: TcgId;
  name: string;
  shortName: string;
  scoreLabel: string;
  defaultInitialScore: number;
  scorePresets: number[];
  available: boolean;
  description: string;
  badge: string;
  accentFrom: string;
  accentTo: string;
  phases: TurnPhase[];
}

export type TurnPhase = 'DP' | 'SP' | 'M1' | 'BP' | 'M2' | 'EP';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  emailLower: string;
  photoURL: string | null;
  friendCode: string;
  createdAt: number;
  lastSeenAt: number;
}

export interface FriendRecord {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  addedAt: number;
}

export interface FriendRequest {
  fromUid: string;
  fromName: string;
  fromEmail: string;
  fromPhoto: string | null;
  createdAt: number;
}

export interface RoomInvite {
  gameId: string;
  roomCode: string;
  roomName: string;
  tcg: TcgId;
  fromUid: string;
  fromName: string;
  fromPhoto: string | null;
  createdAt: number;
}

export type PlayerSlotKey = 'p1' | 'p2';

export interface GamePlayer {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  score: number;
  timeMs: number;
  joinedAt: number;
}

export interface AssistantDevice {
  uid: string;
  displayName: string;
  email: string;
  deviceId: string;
  deviceName: string;
  platform: 'web' | 'android' | 'ios';
  pairedAt: number;
  lastHeartbeatAt: number;
  status: 'ready' | 'scanning' | 'paused';
}

export interface TurnState {
  turnNumber: number;
  activeSlot: PlayerSlotKey | null;
  turnStartedAt: number | null;
  phase: TurnPhase;
}

export interface CardData {
  id: string;
  passcode: string;
  tcg: TcgId;
  nameEn: string;
  nameEs: string;
  type: string;
  descEn: string;
  descEs: string;
  atk?: number | null;
  def?: number | null;
  level?: number | null;
  attribute?: string | null;
  race?: string | null;
  archetype?: string | null;
  imageUrl: string;
  imageSmallUrl?: string | null;
  officialUrl: string;
  extraUrl?: string | null;
  aiSummaryEs?: string | null;
}

export interface JudgeMessage {
  id: string;
  role: 'user' | 'judge';
  authorUid?: string;
  authorName?: string;
  text: string;
  timestamp: number;
}

export type MatchEventKind = 'card' | 'score' | 'turn' | 'system';

export interface MatchEvent {
  id: string;
  kind: MatchEventKind;
  timestamp: number;
  matchElapsedSec: number;
  turnNumber: number;
  turnOwnerSlot: PlayerSlotKey | null;

  playedBySlot?: PlayerSlotKey | 'unknown';
  source?: 'scanner' | 'voice' | 'manual';
  card?: CardData;
  aiExplanationEs?: string;
  aiStatus?: 'pending' | 'ready' | 'error';
  aiContextEs?: string;
  aiContextStatus?: 'idle' | 'pending' | 'ready' | 'error';
  aiRetryRequestedAt?: number | null;
  confidence?: 'high' | 'medium' | 'low';
  corrected?: boolean;
  judgeMessages?: Record<string, JudgeMessage>;

  slot?: PlayerSlotKey;
  playerName?: string;
  delta?: number;
  previousScore?: number;
  newScore?: number;
  changedByUid?: string;

  text?: string;
}

export type GameStatus = 'lobby' | 'active' | 'finished';

export interface GameRoom {
  id: string;
  roomCode: string;
  name: string;
  tcg: TcgId;
  initialScore: number;
  status: GameStatus;
  hostUid: string;
  createdAt: number;
  startedAt?: number | null;
  endedAt?: number | null;
  durationSec?: number | null;
  winner?: PlayerSlotKey | 'draw' | null;
  endReason?: string | null;
  endedByUid?: string | null;
  endedByRole?: 'host' | 'assistant' | 'player' | 'system' | null;
  pairingToken: string;
  players: {
    p1: GamePlayer;
    p2?: GamePlayer | null;
  };
  assistant?: AssistantDevice | null;
  turnState: TurnState;
  events?: Record<string, MatchEvent>;
}

export type PersonalMatchResult = 'win' | 'loss' | 'draw' | 'neutral';

export interface UserGameSummary {
  gameId: string;
  roomCode: string;
  name: string;
  tcg: TcgId;
  status: GameStatus;
  role: 'host' | 'player' | 'assistant';
  p1Uid?: string;
  p2Uid?: string | null;
  p1Name: string;
  p2Name: string;
  p1Score: number;
  p2Score: number;
  winner?: PlayerSlotKey | 'draw' | null;
  myResult?: PersonalMatchResult;
  endReason?: string | null;
  cardCount: number;
  durationSec?: number | null;
  createdAt: number;
  endedAt?: number | null;
}

export interface CardUsageStat {
  passcode: string;
  nameEs: string;
  nameEn: string;
  type: string;
  imageUrl: string;
  officialUrl: string;
  atk?: number | null;
  def?: number | null;
  count: number;
  lastPlayedAt: number;
}

export interface UserStats {
  uid: string;
  totalGames: number;
  wins: number;
  losses: number;
  draws: number;
  currentStreak: number;
  bestStreak: number;
  totalDurationSec: number;
  winDurationSecSum: number;
  totalTurns: number;
  totalCardsPlayed: number;
  biggestHit: number;
  cardUsage?: Record<string, CardUsageStat>;
  countedGames?: Record<string, boolean>;
  updatedAt: number;
}

export interface CardIdentificationResult {
  detected: boolean;
  passcode: string | null;
  nameEn: string | null;
  nameEs: string | null;
  cardTextSnippet: string | null;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}
