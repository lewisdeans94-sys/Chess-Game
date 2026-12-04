import { registerAbilities, type GameSetup } from '../engine';
import { ABILITIES } from './abilities';
import { SIDE_ABILITIES } from './sideAbilities';
import { CAPTURE_GOLD } from './economy';

export * from './abilities';
export * from './economy';
export * from './rarities';

// Content registers itself with the engine on import, so anything that imports content
// (the app, the AI worker, a future server) has every ability available.
registerAbilities(ABILITIES);
registerAbilities(SIDE_ABILITIES);

/** Battle setup defaults from content data (capture gold table, etc.). */
export function withContentRules(setup: GameSetup): GameSetup {
  return { ...setup, rules: { captureGold: { ...CAPTURE_GOLD }, ...setup.rules } };
}
export * from './difficulty';
export * from './sideAbilities';
export * from './relics';
export * from './modifiers';
export * from './bosses';
export * from './armies';
export * from './meta';
export * from './map';
export * from './puzzles';
