import { get, ref, set, update } from 'firebase/database';
import { rtdb } from '../../lib/firebase';
import { stripUndefined } from '../../lib/format';
import { translateYgoNameToEnglish } from '../ai/gemini';
import type { CardData } from '../../types/tcg';

const YGO_API = 'https://db.ygoprodeck.com/api/v7/cardinfo.php';

interface YgoApiCard {
  id: number;
  name: string;
  type: string;
  desc: string;
  atk?: number;
  def?: number;
  level?: number;
  race?: string;
  attribute?: string;
  archetype?: string;
  ygoprodeck_url?: string;
  card_images?: Array<{
    id: number;
    image_url: string;
    image_url_small?: string;
  }>;
}

const memoryCache = new Map<string, CardData>();

async function fetchYgoEndpoint(params: Record<string, string>): Promise<YgoApiCard[]> {
  const url = new URL(YGO_API);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  try {
    const res = await fetch(url.toString());
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: YgoApiCard[] };
    return Array.isArray(json.data) ? json.data : [];
  } catch {
    return [];
  }
}

function buildOfficialUrls(enCard: YgoApiCard): { officialUrl: string; extraUrl: string } {
  const officialUrl =
    enCard.ygoprodeck_url ||
    `https://ygoprodeck.com/card/?search=${encodeURIComponent(String(enCard.id))}`;
  const extraUrl = `https://www.db.yugioh-card.com/yugiohdb/card_search.action?ope=1&sess=1&rp=10&keyword=${encodeURIComponent(
    enCard.name
  )}&stype=1&request_locale=es`;
  return { officialUrl, extraUrl };
}

function mapApiCard(enCard: YgoApiCard): CardData {
  const passcode = String(enCard.id);
  const { officialUrl, extraUrl } = buildOfficialUrls(enCard);
  const img = enCard.card_images?.[0];

  // ALWAYS use canonical official YGOPRODeck API name (never polluted by voice STT!)
  return {
    id: passcode,
    passcode,
    tcg: 'yugioh',
    nameEn: enCard.name,
    nameEs: enCard.name,
    type: enCard.type || 'Card',
    descEn: enCard.desc || '',
    descEs: enCard.desc || '',
    atk: enCard.atk ?? null,
    def: enCard.def ?? null,
    level: enCard.level ?? null,
    attribute: enCard.attribute ?? null,
    race: enCard.race ?? null,
    archetype: enCard.archetype ?? null,
    imageUrl: img?.image_url || '',
    imageSmallUrl: img?.image_url_small || img?.image_url || null,
    officialUrl,
    extraUrl,
    aiSummaryEs: null,
  };
}

async function readCachedCard(passcode: string): Promise<CardData | null> {
  if (memoryCache.has(passcode)) {
    return memoryCache.get(passcode) ?? null;
  }
  try {
    const snap = await get(ref(rtdb, `cardCache/yugioh/${passcode}`));
    if (snap.exists()) {
      const raw = snap.val() as CardData;
      // Guarantee canonical official API name even if an older cache entry had a polluted nameEs
      const card: CardData = {
        ...raw,
        nameEs: raw.nameEn || raw.nameEs,
      };
      memoryCache.set(passcode, card);
      return card;
    }
  } catch {
    // Cache miss or offline
  }
  return null;
}

export async function getCachedCardSummary(passcode: string): Promise<string | null> {
  const cached = await readCachedCard(passcode);
  const text = cached?.aiSummaryEs?.trim();
  return text && text.length > 10 ? text : null;
}

export async function saveCachedCardSummary(
  card: CardData,
  summaryEs: string
): Promise<void> {
  const clean = summaryEs.trim();
  if (!clean) return;
  const updated: CardData = {
    ...card,
    nameEs: card.nameEn || card.nameEs,
    aiSummaryEs: clean,
  };
  memoryCache.set(card.passcode, updated);
  try {
    await update(ref(rtdb, `cardCache/yugioh/${card.passcode}`), {
      aiSummaryEs: clean,
      nameEn: updated.nameEn,
      nameEs: updated.nameEn,
    });
  } catch {
    try {
      await set(ref(rtdb, `cardCache/yugioh/${card.passcode}`), stripUndefined(updated));
    } catch {
      // Non-fatal
    }
  }
}

async function writeCachedCard(card: CardData): Promise<void> {
  memoryCache.set(card.passcode, card);
  try {
    await set(ref(rtdb, `cardCache/yugioh/${card.passcode}`), stripUndefined(card));
  } catch {
    // Non-fatal if cache write fails
  }
}

async function hydrateFromCanonicalId(
  idNum: number,
  preloadedEn?: YgoApiCard
): Promise<CardData | null> {
  const passcode = String(idNum);
  const cached = await readCachedCard(passcode);
  if (cached) {
    return cached;
  }

  const enList = preloadedEn ? [preloadedEn] : await fetchYgoEndpoint({ id: passcode });
  const enCard = enList[0];
  if (!enCard) return null;

  const card = mapApiCard(enCard);
  void writeCachedCard(card);
  return card;
}

export async function lookupYgoCard(query: {
  passcode?: string | null;
  nameEn?: string | null;
  nameEs?: string | null;
}): Promise<CardData | null> {
  // 1. Exact 8-digit passcode (most reliable)
  if (query.passcode) {
    const cleanDigits = query.passcode.replace(/\D/g, '');
    if (cleanDigits.length >= 6 && cleanDigits.length <= 9) {
      const hydrated = await hydrateFromCanonicalId(Number(cleanDigits));
      if (hydrated) return hydrated;
    }
  }

  // 2. Exact English name
  if (query.nameEn && query.nameEn.trim().length > 1) {
    const exactEn = await fetchYgoEndpoint({ name: query.nameEn.trim() });
    if (exactEn[0]) {
      return hydrateFromCanonicalId(exactEn[0].id, exactEn[0]);
    }
  }

  // 3. Fuzzy English search
  if (query.nameEn && query.nameEn.trim().length > 2) {
    const fuzzyEn = await fetchYgoEndpoint({
      fname: query.nameEn.trim(),
      num: '5',
      offset: '0',
    });
    if (fuzzyEn[0]) {
      return hydrateFromCanonicalId(fuzzyEn[0].id, fuzzyEn[0]);
    }
  }

  // 4. Translate Spanish name via Gemini -> query YGOPRODeck
  if (query.nameEs && query.nameEs.trim().length > 2) {
    const translated = await translateYgoNameToEnglish(query.nameEs.trim());
    for (const enCandidate of translated) {
      const res = await fetchYgoEndpoint({ fname: enCandidate, num: '5', offset: '0' });
      if (res[0]) {
        return hydrateFromCanonicalId(res[0].id, res[0]);
      }
    }
  }

  return null;
}

export async function searchYgoCards(term: string): Promise<CardData[]> {
  const cleaned = term.trim();
  if (cleaned.length < 2) return [];

  // Passcode digits search
  if (/^\d{6,9}$/.test(cleaned)) {
    const one = await hydrateFromCanonicalId(Number(cleaned));
    return one ? [one] : [];
  }

  // Direct English fuzzy search (YGOPRODeck v7 API indexes English TCG names)
  const enRes = await fetchYgoEndpoint({ fname: cleaned, num: '10', offset: '0' });
  if (enRes.length > 0) {
    return enRes.map((c) => mapApiCard(c));
  }

  // No English match: likely typed in Spanish -> translate via Gemini and search YGOPRODeck
  const translated = await translateYgoNameToEnglish(cleaned);
  for (const enCandidate of translated) {
    const fallbackRes = await fetchYgoEndpoint({ fname: enCandidate, num: '10', offset: '0' });
    if (fallbackRes.length > 0) {
      return fallbackRes.map((c) => mapApiCard(c));
    }
  }

  return [];
}
