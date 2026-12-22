import type { CardData, TcgConfig, TcgId } from '../../types/tcg';
import { lookupYgoCard, searchYgoCards } from './ygoprodeck';

export const TCG_CATALOG: Record<TcgId, TcgConfig> = {
  yugioh: {
    id: 'yugioh',
    name: 'Yu-Gi-Oh!',
    shortName: 'YGO',
    scoreLabel: 'LP',
    defaultInitialScore: 8000,
    scorePresets: [100, 500, 1000, 1500, 2000],
    available: true,
    description: 'Base oficial YGOPRODeck + Juez IA experto en PSCT, Cadenas y Timing.',
    badge: 'LIVE',
    accentFrom: '#FF4655',
    accentTo: '#F5B731',
    phases: ['DP', 'SP', 'M1', 'BP', 'M2', 'EP'],
  },
  pokemon: {
    id: 'pokemon',
    name: 'Pokémon TCG',
    shortName: 'PKM',
    scoreLabel: 'Premios',
    defaultInitialScore: 6,
    scorePresets: [1, 2, 3],
    available: false,
    description: 'Escaneo de Pokémon, Entrenadores y Energías con cartas de premio.',
    badge: 'PRONTO',
    accentFrom: '#F5B731',
    accentTo: '#00D1FF',
    phases: ['DP', 'M1', 'BP', 'EP'],
  },
  magic: {
    id: 'magic',
    name: 'Magic: The Gathering',
    shortName: 'MTG',
    scoreLabel: 'Vida',
    defaultInitialScore: 20,
    scorePresets: [1, 2, 3, 5, 10],
    available: false,
    description: 'Integración con Scryfall, pila de hechizos y soporte Commander.',
    badge: 'PRONTO',
    accentFrom: '#FF4655',
    accentTo: '#00D1FF',
    phases: ['DP', 'M1', 'BP', 'M2', 'EP'],
  },
  onepiece: {
    id: 'onepiece',
    name: 'One Piece TCG',
    shortName: 'OP',
    scoreLabel: 'Vidas',
    defaultInitialScore: 5,
    scorePresets: [1, 2],
    available: false,
    description: 'Control de DON!!, Líderes y contador de vidas.',
    badge: 'PRONTO',
    accentFrom: '#FF4655',
    accentTo: '#F5B731',
    phases: ['DP', 'M1', 'BP', 'EP'],
  },
};

export const TCG_LIST: TcgConfig[] = Object.values(TCG_CATALOG);

export interface CardCatalogProvider {
  lookupCard: (query: {
    passcode?: string | null;
    nameEn?: string | null;
    nameEs?: string | null;
  }) => Promise<CardData | null>;
  searchCards: (term: string) => Promise<CardData[]>;
}

const PROVIDERS: Partial<Record<TcgId, CardCatalogProvider>> = {
  yugioh: {
    lookupCard: lookupYgoCard,
    searchCards: searchYgoCards,
  },
};

export function getTcgProvider(tcg: TcgId): CardCatalogProvider {
  const provider = PROVIDERS[tcg];
  if (!provider) {
    throw new Error(`El universo TCG "${tcg}" estará disponible próximamente.`);
  }
  return provider;
}
