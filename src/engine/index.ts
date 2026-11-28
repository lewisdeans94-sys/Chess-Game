/**
 * Public surface of the rules engine. Pure TypeScript: no DOM, no UI, no I/O.
 * State in, state + events out.
 */
export * from './types';
export { Rng, seedRng } from './rng';
export {
  FILES,
  fileOf,
  forward,
  inBounds,
  kingsOf,
  otherSide,
  parseSquare,
  pieceAt,
  piecesInBoardOrder,
  positionKey,
  promotionRank,
  rankOf,
  squareName,
  terrainAt,
  toAscii,
  toSquare,
} from './board';
export { MOVEMENT, PIECE_VALUE } from './pieces';
export { anyAttacked, generatePieceMoves, inPromotionZone, isCaptureVetoed, isInCheck, isSafeSquare, pseudoLegalMoves } from './movegen';
export * from './abilities';
export { applyEffects, beginTurn, fullMove, resolveMove } from './resolve';
export {
  DEFAULT_RULES,
  advance,
  applyMove,
  applyMoveRaw,
  computeStatus,
  createGame,
  endTurn,
  legalChild,
  legalMoves,
  legalSuccessors,
  makeMove,
  perft,
  type GameSetup,
  type MoveRequest,
  type PieceSetup,
} from './rules';
export { fromFen, toFen, type FenExtras } from './fen';
export { abilityPrice, attachProblem, grantAbility, loadoutPrice, loadoutProblem, removeAbility, sellValue, withAbility } from './loadout';
