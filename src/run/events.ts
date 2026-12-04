import { EVENT_BY_ID, RARITY_ORDER, RECRUIT_PRICES, RELICS, type EventEffect } from '../content';
import { getAbility, loadoutProblem, withAbility, type AbilityId, type PieceType, type Rarity, type Rng } from '../engine';
import { acquireRelic, armyCap, type RunState } from './run';

/** Mystery events: what each choice's effects do to the run. Pure, deterministic with the given RNG. */

const PIECE_NAME: Record<PieceType, string> = { king: 'king', queen: 'queen', rook: 'rook', bishop: 'bishop', knight: 'knight', pawn: 'pawn' };

/** Why choice `index` of an event can't be taken right now, or null. */
export function eventChoiceProblem(run: RunState, eventId: string, index: number): string | null {
  const choice = EVENT_BY_ID[eventId]?.choices[index];
  if (!choice) return 'No such choice';
  if (choice.needs === 'gold' && run.gold < (choice.cost ?? 0)) return `You need ${choice.cost}g`;
  if (choice.needs === 'pawn' && !run.army.some((p) => p.type === 'pawn')) return 'You have no pawn to give';
  if (choice.needs === 'ability' && !run.army.some((p) => p.abilities.length > 0)) return 'None of your pieces has an ability';
  return null;
}

function teach(run: RunState, rarity: Rarity, rng: Rng): { run: RunState; text: string } {
  const learners = (id: AbilityId) => run.army.filter((p) => loadoutProblem(p.type, p.abilities, id) === null);
  // The asked-for rarity if anything fits, otherwise the nearest rarity below it that does.
  for (let r = RARITY_ORDER.indexOf(rarity); r >= 0; r--) {
    const options = run.abilityPool.filter((id) => getAbility(id).rarity === RARITY_ORDER[r] && learners(id).length > 0);
    if (options.length === 0) continue;
    const id = rng.pick(options);
    const piece = rng.pick(learners(id));
    const { abilities } = withAbility(piece.abilities, id);
    return { run: { ...run, army: run.army.map((p) => (p.uid === piece.uid ? { ...p, abilities } : p)) }, text: `Your ${PIECE_NAME[piece.type]} learned ${getAbility(id).name}.` };
  }
  return { run: { ...run, gold: run.gold + 5 }, text: 'No piece could learn anything new, so you take 5g instead.' };
}

function applyEffect(run: RunState, effect: EventEffect, rng: Rng): { run: RunState; text: string } {
  switch (effect.kind) {
    case 'gold': {
      const gold = Math.max(0, run.gold + effect.amount);
      return { run: { ...run, gold }, text: effect.amount >= 0 ? `You gain ${effect.amount}g.` : `You pay ${-effect.amount}g.` };
    }
    case 'ability':
      return teach(run, effect.rarity, rng);
    case 'relic': {
      const unowned = RELICS.filter((r) => !run.relics.includes(r.id));
      if (unowned.length === 0) return { run: { ...run, gold: run.gold + 10 }, text: 'You already hold every relic, so you take 10g instead.' };
      const relic = rng.pick(unowned);
      return { run: acquireRelic(run, relic.id), text: `You gain the relic ${relic.name}.` };
    }
    case 'recruit': {
      if (run.army.length >= armyCap(run)) {
        const gold = Math.floor(RECRUIT_PRICES[effect.type] / 2);
        return { run: { ...run, gold: run.gold + gold }, text: `Your army is full, so the ${effect.type} leaves you ${gold}g.` };
      }
      return { run: { ...run, army: [...run.army, { uid: run.nextUid, type: effect.type, abilities: [] }], nextUid: run.nextUid + 1 }, text: `A ${effect.type} joins your army.` };
    }
    case 'losePawn': {
      const pawns = run.army.filter((p) => p.type === 'pawn');
      if (pawns.length === 0) return { run, text: '' };
      const lost = rng.pick(pawns);
      return { run: { ...run, army: run.army.filter((p) => p.uid !== lost.uid) }, text: 'You lose a pawn.' };
    }
    case 'loseAbility': {
      const piece = run.army.find((p) => p.abilities.length > 0);
      if (!piece) return { run, text: '' };
      const gone = piece.abilities[0]!;
      return {
        run: { ...run, army: run.army.map((p) => (p.uid === piece.uid ? { ...p, abilities: p.abilities.slice(1) } : p)) },
        text: `Your ${PIECE_NAME[piece.type]} forgets ${getAbility(gone.id).name}.`,
      };
    }
    case 'gamble': {
      // Pay the stake; half the time collect the win. With no stake, losing costs the win amount.
      const won = rng.chance(0.5);
      if (won) return { run: { ...run, gold: run.gold - effect.stake + effect.win }, text: `Luck is with you: you collect ${effect.win}g.` };
      const loss = effect.stake > 0 ? effect.stake : effect.win;
      return { run: { ...run, gold: Math.max(0, run.gold - loss) }, text: `No luck: you lose ${loss}g.` };
    }
    case 'nothing':
      return { run, text: 'You move on.' };
  }
}

/** Apply choice `index` of an event: the new run and a sentence saying what happened. */
export function applyEventChoice(run: RunState, eventId: string, index: number, rng: Rng): { run: RunState; outcome: string } {
  const choice = EVENT_BY_ID[eventId]!.choices[index]!;
  let current = run;
  const texts: string[] = [];
  for (const effect of choice.effects) {
    const res = applyEffect(current, effect, rng);
    current = res.run;
    if (res.text) texts.push(res.text);
  }
  return { run: current, outcome: texts.join(' ') };
}
