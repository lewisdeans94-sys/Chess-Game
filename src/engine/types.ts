/**
 * Core engine types. Everything here is plain, JSON-serialisable data:
 * no classes, no functions, no Maps/Sets, no undefined-vs-missing tricks.
 */

/** White moves toward increasing rank (y). In a run, the player is white. */
export type Side = 'white' | 'black';

export type PieceType = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn';

/** Square index: y * width + x. x = file (0 = left), y = rank (0 = white's back rank). */
export type Square = number;

/**
 * normal  – an ordinary square.
 * blocked – impassable: nothing may stand on it, sliders stop before it (leapers may jump over).
 * hazard  – a pawn that ends its move here (or is moved here by a swap or push) is destroyed.
 *           Other pieces may stand on it safely.
 */
export type Terrain = 'normal' | 'blocked' | 'hazard';

export type PieceId = string;
export type AbilityId = string;

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

/** An ability attached to a piece. Its behaviour lives in the ability's definition; this is only its state. */
export interface AbilityInstance {
  id: AbilityId;
  /** Turns (of the owner) left before a cooldown ability is ready again. 0 = ready. */
  cooldown: number;
  /** For once-per-battle abilities. Reset at the start of every battle. */
  usedThisBattle: boolean;
  /** For once-per-run abilities. Carried across battles by the run. */
  usedThisRun: boolean;
}

export interface Piece {
  id: PieceId;
  type: PieceType;
  side: Side;
  square: Square;
  /** True once the piece has moved this battle (governs the pawn double step). */
  hasMoved: boolean;
  /** At most two (see MAX_ABILITIES_PER_PIECE), in the order they were gained. */
  abilities: AbilityInstance[];
  /** Side-wide abilities (relics, modifiers) this piece has used up this battle. */
  spent?: AbilityId[];
}

export interface Move {
  pieceId: PieceId;
  from: Square;
  /** Where the moving piece ends up. Equal to `from` for actions that don't move it (e.g. Archer). */
  to: Square;
  /** Square of the piece being captured, or null. Differs from `to` for en passant and ranged captures. */
  capture: Square | null;
  /** Set on pawn moves that reach the promotion zone. */
  promotion?: PieceType;
  /** Marks special base moves so the event stream can describe them. */
  special?: 'doubleStep' | 'enPassant';
  /** The ability that grants this move. Its definition resolves anything beyond a plain move/capture. */
  ability?: AbilityId;
  /** An extra square some ability moves need (swap partner, push victim, …). */
  target?: Square;
  /**
   * Choices for abilities that ride along on a capture (e.g. Double Strike's follow-up square,
   * Chain Lightning's target). Keyed by ability id; null = no option was available / taken.
   */
  riders?: Record<AbilityId, Square | null>;
}

export interface EnPassantTarget {
  /** The square the double-stepping pawn passed over (where a capturer lands). */
  square: Square;
  /** Where the capturable pawn now stands. */
  pawnSquare: Square;
}

export type DrawReason = 'stalemate' | 'insufficientMaterial' | 'fiftyMove' | 'repetition';
export type WinReason = 'checkmate' | 'kingCaptured';

export type GameStatus =
  | { kind: 'ongoing' }
  | { kind: 'win'; winner: Side; reason: WinReason }
  | { kind: 'draw'; reason: DrawReason };

export interface RuleOptions {
  /** Pieces a pawn may promote to. */
  promotionTypes: PieceType[];
  /** Half-moves without a capture or pawn move before a draw; null disables. */
  fiftyMoveLimit: number | null;
  /** Occurrences of the same position that end the game in a draw; null disables. */
  repetitionLimit: number | null;
  /** Gold earned for capturing each piece type (before ability modifiers). */
  captureGold: Record<PieceType, number>;
}

/** sfc32 generator state: four unsigned 32-bit integers. */
export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

/** A piece that left the board (captured or destroyed), most recent last. */
export interface GraveyardEntry {
  id: PieceId;
  type: PieceType;
  side: Side;
}

export type BySide<T> = { white: T; black: T };

/** Royal Decree: the side is taking two moves this turn. */
export interface DecreeState {
  side: Side;
  /** 'first': the next move is the first of the two. 'second': the next move is the bonus move. */
  stage: 'first' | 'second';
}

export interface GameState {
  width: number;
  height: number;
  terrain: Terrain[];
  /** Occupancy grid, indexed by Square. */
  squares: (PieceId | null)[];
  /** All pieces on the board, keyed by id. Captured pieces are removed. */
  pieces: Record<PieceId, Piece>;
  turn: Side;
  /** Half-moves played so far. */
  ply: number;
  /** Half-moves since the last capture or pawn move. */
  halfmoveClock: number;
  enPassant: EnPassantTarget | null;
  /** Position keys since the last irreversible move, newest last (for repetition). */
  positionHistory: string[];
  status: GameStatus;
  rng: RngState;
  /** Counter for allocating new piece ids. */
  nextPieceId: number;
  rules: RuleOptions;
  /** Gold each side holds during this battle. */
  gold: BySide<number>;
  /** Pieces each side has lost this battle, oldest first. */
  graveyard: BySide<GraveyardEntry[]>;
  /** The piece that acted in each side's most recent move (for Fortify). */
  lastMover: BySide<PieceId | null>;
  decree: DecreeState | null;
  /**
   * Snapshot of the state when the current turn began, while a turn spans several moves
   * (Royal Decree). Null when this state *is* the start of the turn.
   */
  turnStart: GameState | null;
  /** Snapshot of the state when the opponent's most recent turn began (for Time Warp). */
  previousTurnStart: GameState | null;
  /**
   * Side-wide abilities (relics, enemy modifiers, boss powers): each applies to every piece of that
   * side whose type it fits, as if the piece held it. Turn-start hooks run once per side.
   */
  sideAbilities: BySide<AbilityId[]>;
}

export type GameEvent =
  | { type: 'abilityTriggered'; pieceId: PieceId; abilityId: AbilityId; square: Square }
  | { type: 'moved'; pieceId: PieceId; from: Square; to: Square; special?: 'doubleStep' | 'enPassant'; ability?: AbilityId }
  | { type: 'captured'; pieceId: PieceId; pieceType: PieceType; side: Side; square: Square; by: PieceId }
  | {
      type: 'pieceDestroyed';
      pieceId: PieceId;
      pieceType: PieceType;
      side: Side;
      square: Square;
      /** The ability responsible, or null for terrain. */
      abilityId: AbilityId | null;
      cause: 'ability' | 'hazard';
      by: PieceId | null;
    }
  | { type: 'pieceSpawned'; pieceId: PieceId; pieceType: PieceType; side: Side; square: Square; abilityId: AbilityId }
  | { type: 'swapped'; pieceId: PieceId; otherId: PieceId; from: Square; to: Square; abilityId: AbilityId }
  | { type: 'pushed'; pieceId: PieceId; by: PieceId; from: Square; to: Square; abilityId: AbilityId }
  | { type: 'goldEarned'; side: Side; amount: number; reason: 'capture' | 'ability' | 'refund'; square: Square | null; sources: AbilityId[] }
  | { type: 'goldLost'; side: Side; amount: number; reason: 'ability'; square: Square | null; sources: AbilityId[] }
  | { type: 'promoted'; pieceId: PieceId; square: Square; from: PieceType; to: PieceType }
  | { type: 'abilityRemoved'; pieceId: PieceId; abilityId: AbilityId; reason: 'promotion' | 'consumed' | 'sold' }
  | { type: 'timeWarped'; side: Side; pieceId: PieceId }
  | { type: 'terrainChanged'; squares: Square[]; terrain: Terrain; abilityId: AbilityId }
  | { type: 'extraMove'; side: Side; pieceId: PieceId }
  | { type: 'check'; side: Side; kingIds: PieceId[] }
  | { type: 'gameOver'; status: GameStatus };

export interface ActionSuccess {
  ok: true;
  state: GameState;
  events: GameEvent[];
}

export interface ActionFailure {
  ok: false;
  reason: string;
}

export type ActionResult = ActionSuccess | ActionFailure;
