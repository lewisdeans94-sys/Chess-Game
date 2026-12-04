import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BOSS_BY_ACT, MODIFIER_BY_ID, NODE_BLURB, NODE_LABEL, type BossId } from '../../content';
import type { PieceType } from '../../engine';
import { reachableNodes, type MapNode } from '../../run/map';
import { armyCap, stageLabel, travel, type RunResult, type RunState } from '../../run/run';
import { edgeKey, MAP_HEIGHT, MAP_WIDTH, mapNodePosition, mapNodeRadius, mapPixels, nodeBadgePixels, nodeRingPixels, type ActNumber } from '../../theme';
import { Backdrop } from '../Backdrop';
import { Paths } from '../PixelArt';
import { ArmyList, GoldChip, RelicBar } from './parts';

const BOSS_PIECE: Record<BossId, PieceType> = { twinQueens: 'queen', necromancer: 'bishop', usurper: 'king' };
const LEGEND = ['skirmish', 'elite', 'merchant', 'camp', 'mystery', 'treasure', 'puzzle'] as const;

/** Whole-number scale for the map so its pixels stay crisp (like the board). */
function useMapScale(ref: React.RefObject<HTMLDivElement | null>): number {
  const [scale, setScale] = useState(3);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const dpr = window.devicePixelRatio || 1;
      const maxH = Math.max(320, window.innerHeight * 0.72);
      const s = Math.max(1, Math.floor((Math.min(el.clientWidth, (maxH * MAP_WIDTH) / MAP_HEIGHT) * dpr) / MAP_WIDTH));
      setScale(s / dpr);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return scale;
}

/**
 * The act map: pick the next node. The whole act is visible, boss included; reachable nodes pulse.
 * Tapping a node only selects it and shows its card; the Travel button commits.
 */
export function MapScreen({ run, act, message, onExit }: { run: RunState; act(res: RunResult): RunResult; message: string; onExit(): void }) {
  const actNo = run.act as ActNumber;
  const map = run.map;
  const floors = map.nodes.reduce((m, n) => (n.kind === 'boss' ? m : Math.max(m, n.floor)), 0);
  const reachable = reachableNodes(map);
  const reachIds = new Set(reachable.map((n) => n.id));
  const [selected, setSelected] = useState<string>(reachable[0]?.id ?? 'boss');
  const boxRef = useRef<HTMLDivElement>(null);
  const scale = useMapScale(boxRef);
  const boss = BOSS_BY_ACT[run.act];

  const placed = useMemo(
    () =>
      map.nodes.map((n) => ({
        node: n,
        ...mapNodePosition(n.floor, n.lane, floors),
      })),
    [map.nodes, floors],
  );

  const art = useMemo(() => {
    const walked = new Set<string>();
    for (let i = 1; i < map.visited.length; i++) walked.add(edgeKey(map.visited[i - 1]!, map.visited[i]!));
    const open = new Set<string>(map.position ? reachable.map((n) => edgeKey(map.position!, n.id)) : []);
    return mapPixels({
      act: actNo,
      nodes: placed.map((p) => ({ id: p.node.id, kind: p.node.kind, x: p.x, y: p.y, visited: map.visited.includes(p.node.id), dim: !reachIds.has(p.node.id) && !map.visited.includes(p.node.id) })),
      edges: map.nodes.flatMap((n) => n.next.map((c) => [n.id, c] as [string, string])),
      walked,
      open,
      bossPiece: BOSS_PIECE[boss.id],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, placed, actNo]);

  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * MAP_WIDTH;
    const y = ((e.clientY - rect.top) / rect.height) * MAP_HEIGHT;
    let best: (typeof placed)[number] | null = null;
    let bd = Infinity;
    for (const p of placed) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (best && bd <= mapNodeRadius(best.node.kind) + 6) setSelected(best.node.id);
  };

  const sel = placed.find((p) => p.node.id === selected) ?? placed[0]!;
  const position = placed.find((p) => p.node.id === map.position);

  return (
    <main className="screen map-screen scene">
      <Backdrop act={actNo} />
      <header className="row spread wrap">
        <div>
          <h2>Act {run.act} map</h2>
          <p className="muted">{map.position ? `You are at ${stageLabel(run).split(' · ')[1]?.toLowerCase()}.` : 'Choose where to begin.'} The boss waits at the top.</p>
        </div>
        <GoldChip gold={run.gold} />
      </header>
      {run.lastBattle?.outcome === 'draw' && <p className="shop-blocker">That battle ended in a draw: it counts as passed, but pays no win gold or reward.</p>}
      <div className="map-layout">
        <div className="map-box" ref={boxRef}>
          <svg
            className="act-map"
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            style={{ width: MAP_WIDTH * scale, height: MAP_HEIGHT * scale }}
            shapeRendering="crispEdges"
            onClick={pick}
            role="img"
            aria-label={`Act ${run.act} map. Reachable: ${reachable.map((n) => NODE_LABEL[n.kind]).join(', ')}.`}
          >
            <Paths paths={art} />
            {placed
              .filter((p) => reachIds.has(p.node.id))
              .map((p) => (
                <g key={p.node.id} className="map-pulse">
                  <Paths paths={nodeRingPixels(p.x, p.y, mapNodeRadius(p.node.kind), '#fff3c4')} />
                </g>
              ))}
            <Paths paths={nodeRingPixels(sel.x, sel.y, mapNodeRadius(sel.node.kind), '#ffb35c')} />
            {position && <PawnMarker x={position.x + 8} y={position.y - 14} />}
          </svg>
        </div>
        <div className="map-side">
          <NodeCard
            node={sel.node}
            floors={floors}
            reachable={reachIds.has(sel.node.id)}
            visited={map.visited.includes(sel.node.id)}
            bossName={boss.name}
            bossTwist={boss.twist}
            onTravel={() => act(travel(run, sel.node.id))}
          />
          {message && <p className="shop-blocker">{message}</p>}
          <div className="map-legend" aria-label="Map legend">
            {LEGEND.map((k) => (
              <span key={k}>
                <svg viewBox="0 0 17 17" className="legend-badge" shapeRendering="crispEdges" aria-hidden="true">
                  <Paths paths={nodeBadgePixels(k)} />
                </svg>
                {NODE_LABEL[k]}
              </span>
            ))}
          </div>
        </div>
      </div>
      <RelicBar relics={run.relics} />
      <ArmyList army={run.army} act={actNo} selected={null} title={`Your army (${run.army.length}/${armyCap(run)})`} />
      <div className="row wrap">
        <button type="button" className="ghost" onClick={onExit}>
          Save and quit
        </button>
      </div>
    </main>
  );
}

/** A tiny cream pawn marking where you stand (pixel art at half scale would blur, so it's hand-drawn). */
function PawnMarker({ x, y }: { x: number; y: number }) {
  const rows = ['..EE..', '.EBBE.', '..EE..', '.EBBE.', 'EBBBBE', 'EEEEEE'];
  const color: Record<string, string> = { E: '#8a5d3c', B: '#fff2cf' };
  return (
    <g aria-hidden="true">
      {rows.flatMap((row, j) => [...row].map((ch, i) => (ch === '.' ? null : <rect key={`${i}-${j}`} x={x + i} y={y + j} width={1} height={1} fill={color[ch]} />)))}
    </g>
  );
}

function NodeCard({
  node,
  floors,
  reachable,
  visited,
  bossName,
  bossTwist,
  onTravel,
}: {
  node: MapNode;
  floors: number;
  reachable: boolean;
  visited: boolean;
  bossName: string;
  bossTwist: string;
  onTravel(): void;
}) {
  const where = node.kind === 'boss' ? 'Top of the act' : `Floor ${node.floor} of ${floors}`;
  return (
    <div className="node-card">
      <div className="node-where">{where}</div>
      <h3>{node.kind === 'boss' ? `Boss · ${bossName}` : NODE_LABEL[node.kind]}</h3>
      <p>{node.kind === 'boss' ? `${bossTwist} ${NODE_BLURB.boss}` : NODE_BLURB[node.kind]}</p>
      {node.modifiers.length > 0 && (
        <ul className="info-list">
          {node.modifiers.map((id) => (
            <li key={id}>
              <strong>{MODIFIER_BY_ID[id].name}:</strong> {MODIFIER_BY_ID[id].description}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="pxbtn" disabled={!reachable} onClick={onTravel}>
        {reachable ? (node.kind === 'boss' ? 'Face the boss' : 'Travel here') : visited ? 'Visited' : 'Not reachable yet'}
      </button>
    </div>
  );
}
