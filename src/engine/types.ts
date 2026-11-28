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
 * hazard  – reserved for Phase 5 battle generation; behaves as normal in the rules engine for now.
 */
export type Terrain = 'normal' | 'blocked' | 'hazard';

export type PieceId = string;

export interface Piece {
  id: PieceId;
  type: PieceType;
  side: Side;
  square: Square;
  /** True once the piece has moved this battle (governs the pawn double step). */
  hasMoved: boolean;
}

export interface Move {
  pieceId: PieceId;
  from: Square;
  to: Square;
  /** Square of the piece being captured, or null. Differs from `to` for en passant. */
  capture: Square | null;
  /** Set on pawn moves that reach the promotion rank. */
  promotion?: PieceType;
  /** Marks special moves so the event stream can describe them. */
  special?: 'doubleStep' | 'enPassant';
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
}

/** sfc32 generator state: four unsigned 32-bit integers. */
export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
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
}

export type GameEvent =
  | { type: 'moved'; pieceId: PieceId; from: Square; to: Square; special?: 'doubleStep' | 'enPassant' }
  | { type: 'captured'; pieceId: PieceId; pieceType: PieceType; side: Side; square: Square; by: PieceId }
  | { type: 'promoted'; pieceId: PieceId; square: Square; from: PieceType; to: PieceType }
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
