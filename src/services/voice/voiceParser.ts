export interface SpokenCardCommand {
  type: 'card' | 'passTurn';
  trigger: string;
  cardQuery: string;
  rawTranscript: string;
}

function foldAccents(input: string): string {
  return input
    .toLowerCase()
    .replace(/á/g, 'a')
    .replace(/é/g, 'e')
    .replace(/í/g, 'i')
    .replace(/ó/g, 'o')
    .replace(/ú/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/ñ/g, 'n');
}

const TRIGGER_REGEX =
  /\b(special\s+summon|normal\s+summon|efecto\s+de|invoco|invocar|invoca|activo|activar|activa|coloco|colocar|seteo|setear|juego|jugar|uso|usar|efecto|summon|activate|play)\b/g;

const LEADING_FILLER =
  /^(?:(?:de\s+modo\s+(?:especial|normal)|por\s+(?:fusi[oó]n|sincron[ií]a|xyz|enlace|link|ritual|p[eé]ndulo)|en\s+(?:posici[oó]n\s+de\s+)?(?:ataque|defensa)|la\s+carta|el\s+efecto\s+de|efecto\s+de|el\s+monstruo|la\s+magia|la\s+trampa|a\s+mi|a\s+la|al|a|el|la|los|las|un|una|mi|tu|de|del|the|my|an?)\b[\s,:.-]*)+/i;

const TRAILING_FILLER =
  /(?:[\s,.-]*\b(?:en\s+(?:posici[oó]n\s+de\s+)?(?:ataque|defensa)|boca\s+(?:arriba|abajo)|desde\s+(?:la\s+mano|el\s+cementerio|el\s+deck|el\s+extra\s+deck|mi\s+mano)|de\s+modo\s+(?:especial|normal)|y\s+(?:voy\s+a|pongo|invoco|activo|paso|termino).*|por\s+favor|gracias|listo|ya)\b[\s,.-]*)+$/i;

const EXPLICIT_PASS_REGEX =
  /\b(paso\s+(?:el\s+|mi\s+|de\s+)?turno|te\s+paso(?:\s+el\s+turno)?|termino\s+(?:el\s+|mi\s+)?turno|fin\s+de\s+turno|tu\s+turno|pass\s+turn|end\s+turn)\b/;

const STANDALONE_PASS_REGEX =
  /^(?:bueno\s+|dale\s+|ok\s+|listo\s+|ya\s+|yo\s+|eh\s+|y\s+)*(?:paso|pass)(?:\s+(?:listo|ya|dale|che))?$/;

export function extractSpokenCardCommand(rawTranscript: string): SpokenCardCommand | null {
  const cleaned = rawTranscript.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 4) return null;

  const folded = foldAccents(cleaned)
    .replace(/[.,;:!?¡¿"-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let lastMatch: RegExpExecArray | null = null;
  TRIGGER_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TRIGGER_REGEX.exec(folded)) !== null) {
    lastMatch = m;
  }

  if (lastMatch) {
    const trigger = lastMatch[1];
    let tail = cleaned.slice(lastMatch.index + lastMatch[0].length).trim();
    if (tail) {
      tail = tail.replace(LEADING_FILLER, '').trim();
      tail = tail.replace(TRAILING_FILLER, '').trim();
      tail = tail.replace(/^[\s,.:;!?¡¿"-]+|[\s,.:;!?¡¿"-]+$/g, '').trim();
      if (tail.length >= 3) {
        return { type: 'card', trigger, cardQuery: tail, rawTranscript: cleaned };
      }
    }
  }

  if (EXPLICIT_PASS_REGEX.test(folded) || STANDALONE_PASS_REGEX.test(folded)) {
    return { type: 'passTurn', trigger: 'paso', cardQuery: '', rawTranscript: cleaned };
  }

  return null;
}
