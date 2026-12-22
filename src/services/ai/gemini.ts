import { getGenerativeModel } from 'firebase/ai';
import { ai } from '../../lib/firebase';
import { formatMatchMinute } from '../../lib/format';
import type {
  CardData,
  CardIdentificationResult,
  GameRoom,
  MatchEvent,
} from '../../types/tcg';

const VISION_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash'];
// Fast models first for instant real-time card descriptions (~1s)
const EXPLAIN_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];
// Deeper reasoning model first for Judge Q&A (chains, PSCT timing, rulings)
const REASONING_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];

async function generateWithFallback(
  models: string[],
  parts: Array<string | { inlineData: { data: string; mimeType: string } }>,
  jsonMode = false
): Promise<string> {
  let lastErr: unknown = null;
  for (const modelName of models) {
    try {
      const model = getGenerativeModel(ai, {
        model: modelName,
        generationConfig: jsonMode
          ? { responseMimeType: 'application/json', temperature: 0.1 }
          : { temperature: 0.35 },
      });
      const result = await model.generateContent(parts);
      const text = result.response.text();
      if (text && text.trim().length > 0) {
        return text.trim();
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('No se pudo contactar a Gemini AI Logic.');
}

function cleanJsonText(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : raw).trim();
}

export async function identifyYgoCardFromPhoto(
  base64JpegNoPrefix: string
): Promise<CardIdentificationResult> {
  const prompt = `Eres un identificador experto de cartas físicas de Yu-Gi-Oh! (en inglés o español).
Analiza esta foto tomada desde un celular escáner en una mesa.
Debes responder ÚNICAMENTE un objeto JSON válido con esta estructura exacta:
{
  "detected": boolean,
  "passcode": string | null,
  "nameEn": string | null,
  "nameEs": string | null,
  "cardTextSnippet": string | null,
  "confidence": "high" | "medium" | "low",
  "reason": string
}

Reglas:
- La carta puede estar MUY cerca de la cámara, parcialmente cortada en los bordes, girada 90° o 180°, inclinada, ligeramente desenfocada o con reflejo del folio protector. Reconocela igualmente usando cualquier pista visible (ilustración, título parcial en inglés o español, ATK/DEF, nivel, atributo o fragmentos del texto).
- Solo responde "detected": false si genuinamente NO hay ninguna carta de Yu-Gi-Oh! visible (por ejemplo mesa vacía, techo o mano tapándola por completo).
- Si se ve el código numérico de 8 dígitos en la esquina inferior izquierda, ponelo en "passcode" (solo dígitos). Si quedó fuera de cuadro o borroso, poné null y completá "nameEn" y "nameEs".
- Identifica SIEMPRE el nombre oficial en inglés ("nameEn") aunque la carta esté en español, y también "nameEs".`;

  const raw = await generateWithFallback(
    VISION_MODELS,
    [
      prompt,
      {
        inlineData: {
          data: base64JpegNoPrefix,
          mimeType: 'image/jpeg',
        },
      },
    ],
    true
  );

  try {
    const parsed = JSON.parse(cleanJsonText(raw)) as Partial<CardIdentificationResult>;
    return {
      detected: Boolean(parsed.detected),
      passcode: parsed.passcode ? String(parsed.passcode).replace(/\D/g, '') || null : null,
      nameEn: parsed.nameEn ? String(parsed.nameEn).trim() : null,
      nameEs: parsed.nameEs ? String(parsed.nameEs).trim() : null,
      cardTextSnippet: parsed.cardTextSnippet ? String(parsed.cardTextSnippet).trim() : null,
      confidence:
        parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
          ? parsed.confidence
          : 'medium',
      reason: parsed.reason ? String(parsed.reason) : '',
    };
  } catch {
    return {
      detected: false,
      passcode: null,
      nameEn: null,
      nameEs: null,
      cardTextSnippet: null,
      confidence: 'low',
      reason: 'No se pudo interpretar la respuesta de visión.',
    };
  }
}

function summarizeRecentHistory(room: GameRoom, maxEvents = 14): string {
  const all = Object.values(room.events || {}).sort((a, b) => a.timestamp - b.timestamp);
  const recent = all.slice(-maxEvents);
  if (recent.length === 0) return 'Inicio del duelo (sin jugadas previas registradas).';

  return recent
    .map((ev) => {
      const time = formatMatchMinute(ev.matchElapsedSec);
      const turn = `Turno ${ev.turnNumber || 1}`;
      if (ev.kind === 'card' && ev.card) {
        const who =
          ev.playedBySlot === 'p1'
            ? room.players.p1.displayName
            : ev.playedBySlot === 'p2' && room.players.p2
            ? room.players.p2.displayName
            : 'Jugador sin confirmar';
        return `- [${time} | ${turn}] ${who} jugó "${ev.card.nameEs}" (${ev.card.nameEn} - ${ev.card.type})`;
      }
      if (ev.kind === 'score') {
        const sign = (ev.delta || 0) >= 0 ? '+' : '';
        return `- [${time} | ${turn}] Score: ${ev.playerName} ${sign}${ev.delta} LP (ahora ${ev.newScore})`;
      }
      if (ev.kind === 'turn') {
        return `- [${time}] Cambio de turno → Turno ${ev.turnNumber} de ${ev.playerName}`;
      }
      return `- [${time}] ${ev.text || ''}`;
    })
    .join('\n');
}

export async function resolveSpokenYgoCardName(spokenQuery: string): Promise<{
  matched: boolean;
  nameEn: string | null;
  nameEs: string | null;
}> {
  const safe = spokenQuery.replace(/"/g, '');
  const prompt = `Eres un experto en Yu-Gi-Oh! TCG. Un jugador dijo por voz (en español o pronunciando un nombre inglés con acento español) el nombre de una carta de Yu-Gi-Oh! y el micrófono transcribió:
"${safe}"

Identifica la carta oficial de Yu-Gi-Oh! más probable aunque haya errores fonéticos del dictado por voz (ej: "caligo clau crou" -> "Caligo Claw Crow", "agujero oscuro" -> "Dark Hole", "flor de ceniza" -> "Ash Blossom & Joyous Spring", "tifon del espacio mistico" -> "Mystical Space Typhoon").
Responde ÚNICAMENTE un JSON válido:
{
  "matched": boolean,
  "nameEn": string | null,
  "nameEs": string | null
}
Si claramente NO corresponde a ninguna carta de Yu-Gi-Oh! real, responde {"matched": false, "nameEn": null, "nameEs": null}.`;

  try {
    const raw = await generateWithFallback(EXPLAIN_MODELS, [prompt], true);
    const parsed = JSON.parse(cleanJsonText(raw)) as {
      matched?: boolean;
      nameEn?: string | null;
      nameEs?: string | null;
    };
    return {
      matched: Boolean(parsed.matched),
      nameEn: parsed.nameEn ? String(parsed.nameEn).trim() : null,
      nameEs: parsed.nameEs ? String(parsed.nameEs).trim() : null,
    };
  } catch {
    return { matched: false, nameEn: null, nameEs: null };
  }
}

export async function translateYgoNameToEnglish(spanishTerm: string): Promise<string[]> {
  const prompt = `Traduce este término o nombre parcial de carta de Yu-Gi-Oh! del español al nombre oficial en inglés del TCG.
Devuelve SOLO un JSON array de 1 a 3 strings en inglés (sin texto extra).
Ejemplo entrada: "Mago Oscuro" -> ["Dark Magician"]
Ejemplo entrada: "Agujero Oscuro" -> ["Dark Hole"]
Ejemplo entrada: "Flor de Ceniza" -> ["Ash Blossom & Joyous Spring"]
Entrada: "${spanishTerm.replace(/"/g, '')}"`;

  try {
    const raw = await generateWithFallback(VISION_MODELS, [prompt], true);
    const parsed = JSON.parse(cleanJsonText(raw));
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 1).slice(0, 3);
    }
  } catch {
    // Fallback ignored
  }
  return [];
}

/**
 * Reusable card-level Spanish explanation cached permanently in cardCache/yugioh/{passcode}.
 * Generated ONCE per unique card across all matches so repeated plays cost 0 Gemini calls!
 */
export async function explainCardBaseSummary(card: CardData): Promise<string> {
  const prompt = `Eres un Juez oficial de Yu-Gi-Oh! que explica cartas en español rioplatense/neutro muy claro.

REGLA DE ORO: NUNCA inventes efectos. Basate EXCLUSIVAMENTE en el texto oficial PSCT provisto abajo.

=== CARTA ===
- Nombre oficial: ${card.nameEn}
- Tipo: ${card.type}${card.atk != null ? ` | ATK ${card.atk} / DEF ${card.def ?? '?'}` : ''}${card.level != null ? ` | Nivel/Rango ${card.level}` : ''}
- Texto oficial EN (PSCT): ${card.descEn}

Responde de forma MUY clara, directa y corta (máximo 110 palabras). NO incluyas saludos ni introducción; empezá directamente por la primera viñeta usando exactamente estos 2 puntos:
• **Qué hace en criollo:** traducción fiel y explicación simple de su efecto real.
• **Cuándo se puede usar:** en qué fase/turno se activa, velocidad, costo o restricción (ej. "una vez por turno", descartar, tributar).`;

  return generateWithFallback(EXPLAIN_MODELS, [prompt], false);
}

export async function explainCardInMatchContext(
  card: CardData,
  room: GameRoom
): Promise<string> {
  const p1 = room.players.p1;
  const p2 = room.players.p2;
  const activePlayerName =
    room.turnState.activeSlot === 'p1'
      ? p1.displayName
      : room.turnState.activeSlot === 'p2' && p2
      ? p2.displayName
      : 'No definido';

  const history = summarizeRecentHistory(room, 12);

  const prompt = `Eres un Juez oficial y relator amigable de Yu-Gi-Oh! que ayuda a dos personas jugando en casa en español rioplatense/neutro claro.

REGLA DE ORO: NUNCA inventes efectos. Basate EXCLUSIVAMENTE en el texto oficial de la carta provisto abajo.

=== ESTADO DEL DUELO ===
- Sala: ${room.name}
- Jugador 1: ${p1.displayName} (${p1.score} LP)
- Jugador 2: ${p2 ? `${p2.displayName} (${p2.score} LP)` : 'Esperando'}
- Turno actual: Turno ${room.turnState.turnNumber || 1} — Turno de: ${activePlayerName} (Fase: ${room.turnState.phase || 'M1'})

=== ÚLTIMAS JUGADAS ===
${history}

=== CARTA RECIÉN JUGADA ===
- Nombre ES: ${card.nameEs}
- Nombre EN: ${card.nameEn}
- Tipo: ${card.type}${card.atk != null ? ` | ATK ${card.atk} / DEF ${card.def ?? '?'}` : ''}${card.level != null ? ` | Nivel/Rango ${card.level}` : ''}
- Texto oficial EN (PSCT): ${card.descEn}

Responde de forma MUY clara, directa y corta (máximo 140 palabras). NO incluyas saludos ni introducción; empezá directamente por la primera viñeta usando exactamente estos 3 puntos:
• **Qué hace en criollo:** traducción fiel y explicación simple de su efecto real.
• **Cuándo se puede usar:** en qué fase/turno se activa, si tiene costo o condición (ej. descartar, "una vez por turno", velocidad de trampa/rápida).
• **En esta jugada:** 1 o 2 líneas conectando con el contexto actual o un consejo clave de regla (ej. si selecciona/destruye o cuidado con cadenas).`;

  return generateWithFallback(EXPLAIN_MODELS, [prompt], false);
}

export async function askJudgeQuestion(params: {
  room: GameRoom;
  targetEvent: MatchEvent;
  question: string;
}): Promise<string> {
  const { room, targetEvent, question } = params;
  const p1 = room.players.p1;
  const p2 = room.players.p2;
  const card = targetEvent.card;

  const history = summarizeRecentHistory(room, 18);

  // Also include official texts of recent distinct cards so the Judge never guesses interactions!
  const recentCardEvents = Object.values(room.events || {})
    .filter((ev) => ev.kind === 'card' && ev.card)
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-8);

  const uniqueCardsMap = new Map<string, CardData>();
  for (const ev of recentCardEvents) {
    if (ev.card) uniqueCardsMap.set(ev.card.passcode, ev.card);
  }
  if (card) uniqueCardsMap.set(card.passcode, card);

  const cardsReference = Array.from(uniqueCardsMap.values())
    .map(
      (c) =>
        `[${c.nameEs} / ${c.nameEn}] (${c.type})\nEN: ${c.descEn}\nES: ${c.descEs}`
    )
    .join('\n\n');

  const priorThread = Object.values(targetEvent.judgeMessages || {})
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-6)
    .map((m) => `${m.role === 'user' ? m.authorName || 'Jugador' : 'Juez IA'}: ${m.text}`)
    .join('\n');

  const prompt = `Eres un Juez certificado de Yu-Gi-Oh! (experto en PSCT, Cadenas, Velocidad de Hechizo, Timing, Costo vs Efecto, Seleccionar vs No seleccionar).
Responde la duda de los jugadores en español claro y conciso. Basate SOLO en los textos oficiales provistos; si falta información del tablero físico (como cartas boca abajo o en mano), acláralo brevemente.

=== ESTADO DEL DUELO ===
- ${p1.displayName}: ${p1.score} LP
- ${p2 ? `${p2.displayName}: ${p2.score} LP` : 'Jugador 2 pendiente'}
- Turno actual: ${room.turnState.turnNumber || 1}

=== LÍNEA DE TIEMPO RECIENTE ===
${history}

=== TEXTOS OFICIALES DE CARTAS EN JUEGO ===
${cardsReference}

=== JUGADA CONSULTADA ===
${
  card
    ? `Carta "${card.nameEs}" (${card.nameEn}) jugada en ${formatMatchMinute(
        targetEvent.matchElapsedSec
      )} (Turno ${targetEvent.turnNumber}).`
    : 'Consulta general del duelo.'
}

${priorThread ? `=== CONSULTAS PREVIAS EN ESTA JUGADA ===\n${priorThread}\n` : ''}
=== PREGUNTA ACTUAL ===
${question}

Responde directo al grano (primero "Sí / No / Depende" si aplica) y explica el porqué citando la parte exacta del texto oficial.`;

  return generateWithFallback(REASONING_MODELS, [prompt], false);
}
