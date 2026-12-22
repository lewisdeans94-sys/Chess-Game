# Demolition yard

A physics sandbox for knocking buildings down. It lives in its own folder and shares nothing with Pawn Again.

    npm install
    npm run dev        # play locally
    npm test           # all tests
    npm run typecheck
    npm run build      # static site in dist/, works from any folder

## Controls

Drag to look, pinch or scroll to zoom, two fingers or right-drag to pan, tap to use the tool.
Keys: 1 to 5 pick a tool, Enter detonates, R rebuild, S slow motion, L show load, M sound, arrows turn the view.

## How the physics works

Every structure is hundreds of pieces joined by bonds. Each step (1/60 s):

1. Rapier (`@dimforge/rapier3d-simd-compat`) moves rigid bodies and finds contacts.
2. `src/sim/lattice.ts` solves how gravity, contacts, blasts and shaking load every bond (an implicit
   rigid-body-spring network), and turns that into tension, shear, bending and compression stress.
3. Bonds over their material strength (`src/sim/materials.ts`) crack. A cracked bond still carries compression and
   friction, so walls stay stacked until something moves them.
4. Pieces that lost their path to the ground become bodies of their own and keep the momentum they had.

Checks: a cantilever's bending stress matches the textbook formula, unloaded structures stand without a single broken
bond, collapses do not gain energy, and drawn pieces stay where the simulation has them.

## What is approximated

- Stiffness is about a twentieth of the real value, so sway is visible and the solver stays stable. Strengths and
  densities are realistic; reinforcement in concrete is averaged into each bond, not modelled bar by bar.
- Pieces are cut in advance. They separate along those cuts and do not shatter further, except where a charge
  pulverises them. Steel bends only by joints giving way.
- Blasts are an impulse that falls off with distance plus damage close in. There is no pressure wave around corners.
- Crumbs, splinters, glass shards and dust are visual only.
- The earthquake shakes the structure in the ground's own frame of reference, which is equivalent to moving the ground.

## Rendering

All pieces are one mesh; the shader reads each piece's position from a texture. Light is a soft-edged sun shadow plus
16 sky patches that each have a shadow map, refreshed a few per frame. Surfaces are generated on the graphics card at
start-up. Sharpness drops automatically if the device cannot keep up; add `?q=low`, `medium` or `high` to force a level.

The sky's light and colour come from the "sunrise" panorama by Poly Haven (CC0), packed by `scripts/make-sky.mjs`.

## Not built yet

Building your own structures.
