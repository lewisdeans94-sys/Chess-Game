import { getAbility, type AbilityId, type Move, type PieceType, type Square } from '../../engine';

/**
 * Turning taps into one exact move.
 *
 * Tapping a destination (or an ability action) gives a set of candidate moves. They may differ in
 * which ability is used, the promotion piece, a target square, a capture square, or a rider choice
 * (Double Strike's follow-up, Chain Lightning's target). `nextQuestion` asks only about the first
 * dimension that is actually ambiguous; `answer` narrows the set. When no question remains, all
 * candidates are the same move and the first one is played.
 */

export type Question =
  | { kind: 'ability'; prompt: string; options: { ability: AbilityId | null; label: string }[] }
  | { kind: 'promotion'; prompt: string; options: PieceType[] }
  | { kind: 'square'; field: SquareField; prompt: string; squares: Square[]; allowNone: boolean };

export type SquareField = 'target' | 'capture' | `rider:${string}`;

export type Answer =
  | { kind: 'ability'; ability: AbilityId | null }
  | { kind: 'promotion'; piece: PieceType }
  | { kind: 'square'; field: SquareField; square: Square | null };

function distinct<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function riderIds(candidates: Move[]): string[] {
  return distinct(candidates.flatMap((m) => Object.keys(m.riders ?? {}))).sort();
}

function fieldValue(m: Move, field: SquareField): Square | null {
  if (field === 'target') return m.target ?? null;
  if (field === 'capture') return m.capture;
  return m.riders?.[field.slice('rider:'.length)] ?? null;
}

const RIDER_PROMPTS: Record<string, string> = {
  doubleStrike: 'Double Strike: tap a square for the extra step, or skip it.',
  chainLightning: 'Chain Lightning: tap the pawn to destroy.',
};

export function nextQuestion(candidates: Move[]): Question | null {
  if (candidates.length <= 1) return null;

  const abilities = distinct(candidates.map((m) => m.ability ?? null));
  if (abilities.length > 1) {
    return {
      kind: 'ability',
      prompt: 'Which move?',
      options: abilities.map((a) => ({ ability: a, label: a === null ? 'Normal move' : getAbility(a).name })),
    };
  }

  const promotions = distinct(candidates.map((m) => m.promotion ?? null)).filter((p): p is PieceType => p !== null);
  if (promotions.length > 1) return { kind: 'promotion', prompt: 'Promote to…', options: promotions };

  const fields: SquareField[] = ['target', 'capture', ...riderIds(candidates).map((id) => `rider:${id}` as const)];
  for (const field of fields) {
    const values = distinct(candidates.map((m) => fieldValue(m, field)));
    if (values.length <= 1) continue;
    const squares = values.filter((v): v is Square => v !== null).sort((a, b) => a - b);
    const riderId = field.startsWith('rider:') ? field.slice('rider:'.length) : null;
    const prompt =
      field === 'target'
        ? 'Choose a target square.'
        : field === 'capture'
          ? 'Choose what to capture.'
          : (RIDER_PROMPTS[riderId!] ?? `${getAbility(riderId!).name}: choose a square.`);
    return { kind: 'square', field, prompt, squares, allowNone: values.includes(null) };
  }
  return null;
}

export function answer(candidates: Move[], a: Answer): Move[] {
  switch (a.kind) {
    case 'ability':
      return candidates.filter((m) => (m.ability ?? null) === a.ability);
    case 'promotion':
      return candidates.filter((m) => m.promotion === a.piece);
    case 'square':
      return candidates.filter((m) => fieldValue(m, a.field) === a.square);
  }
}

/** Split a piece's legal moves into board destinations and "stay put" ability actions. */
export function groupMoves(moves: Move[]): { destinations: Map<Square, Move[]>; actions: Map<AbilityId, Move[]> } {
  const destinations = new Map<Square, Move[]>();
  const actions = new Map<AbilityId, Move[]>();
  for (const m of moves) {
    if (m.to === m.from && m.ability) {
      const list = actions.get(m.ability) ?? [];
      list.push(m);
      actions.set(m.ability, list);
    } else {
      const list = destinations.get(m.to) ?? [];
      list.push(m);
      destinations.set(m.to, list);
    }
  }
  return { destinations, actions };
}
