# layered-dressup-runtime

A generic 2.5D layered skeletal skin-swap runtime for dress-up games,
in dependency-free JavaScript (ES modules, browser + Node).

Extracted from a working dress-up game prototype. This repository ships
**code only** — no character artwork. The demo draws geometric
placeholder layers so the mechanics can be seen and tested without any
art assets.

## The idea

Instead of regenerating a character per outfit (identity drift) or
stretching one image (distortion), every garment is a transparent layer
authored on the **same canvas, same pose, same coordinates** as the base
body — the classic Spine "mix and match" skin model, reimplemented with
free tooling:

- **Identity is locked.** The base layer is never redrawn; garments are
  independent skins composited over it in a fixed draw order.
- **One skeleton, all outfits.** Body and garments are cut by the same
  region masks and driven by the same bone transforms, so a sleeve
  follows the wrist because it is skinned by the same vertices.
- **Swap mid-action.** Wardrobe state is separate from the animation
  clock; changing clothes during a wave does not reset the wave.

## Features

- `createWardrobe` — slot-based outfit state (top / bottom / dress /
  outer / …), toggle-to-unequip, mutual-exclusion groups (a one-piece
  dress excludes top+bottom and vice versa), draw-order resolution.
- `armVertex` — arm mesh skinning: shoulder FK and elbow FK blended by
  signed distance to the elbow line, with a shoulder-cap falloff so
  sleeve caps stay seated. The forearm bends; the arm does not rotate
  rigidly.
- `legVertex` — leg mesh skinning: hip swing/depth-scale, knee bend and
  ankle bend as foreshortening, height-blended weights, sole correction.
- `gaitPose` — continuous two-leg gait (1.6 s / two steps, 60% stance):
  stance soles are locked to the perspective ground line (no foot
  sliding), swing soles lift with knee bend, start/stop envelope
  returns to standing pose, pelvis bob and weight shift included.
- `idleWavePose` — breathing, weight sway, hem lag, and a wave envelope
  with forearm oscillation.
- `drawMesh` — deforming-grid image rendering: each grid cell is split
  into triangles drawn with fitted affine transforms, for skinned
  garment layers on Canvas 2D.

## Quick start

```sh
npm test          # node --test, no dependencies to install
npm run demo      # serves the placeholder demo at localhost:8765/examples/
```

```js
import { createWardrobe, idleWavePose, armVertex } from 'layered-dressup-runtime';

const wardrobe = createWardrobe({
  items: {
    tee:   { slot: 'top' },
    skirt: { slot: 'bottom' },
    gown:  { slot: 'dress' },
  },
  order: ['base', 'skirt', 'gown', 'tee'],
  exclusive: [['dress', 'top', 'bottom']],
  initial: { top: 'tee', bottom: 'skirt' },
});

wardrobe.equip('gown');        // clears top + bottom
wardrobe.activeIds();          // ['base', 'gown']
```

## Making real garment layers

1. Freeze one base pose and canvas size (the prototype used 1024×1536).
2. Draw each garment on that canvas over the base; export transparent PNG.
   Never non-uniformly scale or liquify a garment to fit — re-author it.
3. Split front/back layers where occlusion needs it (e.g. a gown train
   behind the body, skirt back panel).
4. Register the item in a slot; the runtime handles exclusion and order.
5. Cut body and garments with the same region masks (head / torso /
   upper arm / forearm / hem) so every layer skins identically.

New-garment cost in the prototype: one layered drawing + slot
registration. No new animation work — actions are authored once.

## Status

Early extraction (0.1.0). The mechanics above are covered by unit tests;
the placeholder demo exercises wardrobe, wave, and gait. Known limits:
front-view gait expresses knee bend as foreshortening (weaker than a
side view), and mask authoring is currently manual.

## License

MIT — see [LICENSE](LICENSE).
