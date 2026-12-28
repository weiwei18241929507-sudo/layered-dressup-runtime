// layered-dressup-runtime — generic 2.5D layered skeletal skin-swap runtime.
// Extracted from a dress-up game prototype; contains no character artwork.
// All coordinates are in the caller's shared canvas space: every garment
// layer is authored on the same canvas as the base body, so swapping a
// skin never rescales or re-registers artwork.

export const clamp01 = t => Math.max(0, Math.min(1, t));
export const smoothstep = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

export function rotatePoint(x, y, cx, cy, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), dx = x - cx, dy = y - cy;
  return [cx + dx * c - dy * s, cy + dx * s + dy * c];
}

/**
 * Wardrobe state: one item per slot, draw order, and mutual-exclusion
 * groups (e.g. a one-piece dress excludes top+bottom, and equipping a
 * top or bottom clears the dress). Toggling the equipped item unequips it.
 * Equipping never touches animation state — callers keep their own clock,
 * so outfits can change mid-action without resetting the action.
 */
export function createWardrobe({ items, order, exclusive = [], initial = {} }) {
  const fit = { ...initial };
  for (const item of Object.values(items)) if (!(item.slot in fit)) fit[item.slot] = null;
  return {
    get fit() { return { ...fit }; },
    equip(id) {
      const item = items[id];
      if (!item) throw new Error(`unknown item: ${id}`);
      const turningOn = fit[item.slot] !== id;
      fit[item.slot] = turningOn ? id : null;
      if (turningOn) {
        for (const group of exclusive) {
          if (group.includes(item.slot)) {
            for (const slot of group) if (slot !== item.slot) fit[slot] = null;
          }
        }
      }
      return { ...fit };
    },
    setFit(patch) { Object.assign(fit, patch); return { ...fit }; },
    /** Equipped item ids in draw order, base layer first. */
    activeIds(base = 'base') {
      const on = new Set([base, ...Object.values(fit).filter(Boolean)]);
      return order.filter(id => on.has(id));
    },
  };
}

/**
 * Arm mesh-skinning vertex: blend shoulder FK and elbow FK by signed
 * distance to the elbow line, so the forearm bends at the elbow instead
 * of the whole arm rotating rigidly. A shoulder-cap falloff keeps the
 * sleeve cap seated in the shoulder socket.
 * bone = { shoulder:[x,y], elbow:[x,y] }; pose = { upperRot, foreRot, torsoY }
 */
export function armVertex(x, y, bone, pose, blendWidth = 110) {
  const [sx, sy] = bone.shoulder, [ex, ey] = bone.elbow;
  const ux = ex - sx, uy = ey - sy, len = Math.hypot(ux, uy) || 1;
  const d = ((x - ex) * ux + (y - ey) * uy) / len;
  const w = smoothstep((d + blendWidth / 2) / blendWidth);
  const ds = Math.hypot(x - sx, y - sy);
  const cap = 0.55 + 0.45 * smoothstep((ds - 35) / 120);
  const a = rotatePoint(x, y, sx, sy + (pose.torsoY || 0), pose.upperRot * cap);
  let b = rotatePoint(x, y, ex, ey, pose.foreRot);
  b = rotatePoint(b[0], b[1], sx, sy + (pose.torsoY || 0), pose.upperRot * cap);
  return [a[0] * (1 - w) + b[0] * w, a[1] * (1 - w) + b[1] * w];
}

/**
 * Leg mesh-skinning vertex: hip swing/depth-scale, knee bend expressed as
 * shin foreshortening, ankle bend as foot foreshortening, weights blended
 * by height. `leg.corr` is a sole correction (see gaitPose) faded in
 * toward the foot so the sole lands exactly on its target trajectory.
 * leg = { hip, knee, ankle, scale, swing, bend, corr:[dx,dy] }
 */
export function legVertex(x, y, leg) {
  const rawPoint = pt => {
    const [hx, hy] = leg.hip;
    return rotatePoint(hx + (pt[0] - hx) * leg.scale, hy + (pt[1] - hy) * leg.scale, hx, hy, leg.swing);
  };
  const p1 = rawPoint([x, y]);
  const kneeT = rawPoint(leg.knee), shinS = 1 - 0.22 * leg.bend;
  const p2 = [kneeT[0] + (p1[0] - kneeT[0]) * shinS, kneeT[1] + (p1[1] - kneeT[1]) * shinS];
  const ank0 = rawPoint(leg.ankle);
  const ankT = [kneeT[0] + (ank0[0] - kneeT[0]) * shinS, kneeT[1] + (ank0[1] - kneeT[1]) * shinS];
  const footS = 1 - 0.22 * leg.bend;
  const p3 = [ankT[0] + (p2[0] - ankT[0]) * footS, ankT[1] + (p2[1] - ankT[1]) * footS];
  const wK = smoothstep((y - (leg.knee[1] - 60)) / 120);
  const wA = smoothstep((y - (leg.ankle[1] - 40)) / 80);
  let vx = p1[0] * (1 - wK) + p2[0] * wK;
  let vy = p1[1] * (1 - wK) + p2[1] * wK;
  vx = vx * (1 - wA) + p3[0] * wA;
  vy = vy * (1 - wA) + p3[1] * wA;
  const w = smoothstep((y - 790) / 520);
  const corr = leg.corr || [0, 0];
  return [vx + corr[0] * w, vy + corr[1] * w];
}

/**
 * Continuous two-leg gait. Period 1.6s = two steps, stance 60% / swing
 * 40%, legs in antiphase, start/stop envelope returns to standing pose.
 * During stance the sole target is locked to the perspective ground line
 * (no foot sliding); during swing it lifts and the knee bends.
 * legs: [{ name, sole:[x,y], off, dir }] — off is phase offset (0 / 0.5).
 */
export function gaitPose(elapsed, legs, { duration = 4, centerX = 512 } = {}) {
  const amp = smoothstep(elapsed / 0.35) * smoothstep((duration - elapsed) / 0.35);
  const out = legs.map(L => {
    const u = (((elapsed / 1.6 + L.off) % 1) + 1) % 1;
    const stance = u < 0.6;
    const z = stance ? Math.cos(Math.PI * u / 0.6) : -Math.cos(Math.PI * (u - 0.6) / 0.4);
    const sw = stance ? 0 : (u - 0.6) / 0.4;
    const lift = stance ? 0 : Math.pow(Math.sin(Math.PI * sw), 1.3) * 54;
    const bend = (stance
      ? 0.08 + 0.10 * Math.sin(Math.PI * u / 0.6)
      : 0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, sw * 1.15))) * amp;
    const groundY = 1478 + 30 * z;
    const tx = centerX + (L.sole[0] - centerX) * (0.94 + 0.06 * z);
    return {
      ...L, u, stance, z, lift, bend, groundY,
      contact: stance ? Math.min(smoothstep(u / 0.05), smoothstep((0.6 - u) / 0.05)) : 0,
      scale: 1 + 0.02 * z * amp,
      swing: 0.035 * z * L.dir * amp,
      targetX: L.sole[0] + (tx - L.sole[0]) * amp,
      targetY: L.sole[1] + (groundY - lift - L.sole[1]) * amp,
    };
  });
  return {
    amp,
    pelvisY: amp * (2 - 8 * (0.5 - 0.5 * Math.cos(2 * Math.PI * elapsed / 0.8))),
    pelvisX: amp * 7 * Math.sin(2 * Math.PI * elapsed / 1.6),
    legs: out,
  };
}

/** Idle breathing/sway + wave envelope pose channels. */
export function idleWavePose(t, waveElapsed = null) {
  const breath = Math.sin(t * 2 * Math.PI / 3.6);
  const sway = Math.sin(t * 2 * Math.PI / 7);
  let wave = 0, waveOsc = 0;
  if (waveElapsed !== null) {
    const e = waveElapsed;
    wave = smoothstep(e / 0.9) * (e > 3.0 ? smoothstep((4.0 - e) / 1) : 1);
    waveOsc = Math.sin(Math.max(0, e - 0.8) * 2 * Math.PI * 1.7) * wave;
  }
  return {
    breath, sway, wave, waveOsc,
    rootRot: sway * 0.006, rootX: sway * 5,
    headY: -3.2 * breath - 1, headRot: sway * 0.012 + breath * 0.004,
    torsoY: -2.4 * breath, torsoRot: sway * 0.008,
    upperRot: -0.98 * wave + breath * 0.015,
    foreRot: -1.22 * wave + waveOsc * 0.32,
    hemRot: Math.sin(t * 2 * Math.PI / 7 - 0.7) * 0.014,
  };
}

/**
 * Draw an image through a deforming grid: each cell is split into two
 * triangles, each rendered with an affine transform fitted to the
 * displaced vertices. fn(x, y) returns the displaced [x, y].
 */
export function drawMesh(ctx, img, x0, x1, y0, y1, nx, ny, fn) {
  const V = [];
  for (let j = 0; j <= ny; j++) {
    V[j] = [];
    for (let i = 0; i <= nx; i++) {
      const x = x0 + (x1 - x0) * i / nx, y = y0 + (y1 - y0) * j / ny;
      const v = fn(x, y);
      V[j][i] = [x, y, v[0], v[1]];
    }
  }
  const tri = (A, B, C) => {
    // Affine fit: dest = M * src + t, from the three vertex pairs.
    const ux = B[0] - A[0], uy = B[1] - A[1], vx = C[0] - A[0], vy = C[1] - A[1];
    const Ux = B[2] - A[2], Uy = B[3] - A[3], Vx = C[2] - A[2], Vy = C[3] - A[3];
    const d = ux * vy - vx * uy;
    if (!d) return;
    const m11 = (Ux * vy - Vx * uy) / d;   // x' = m11*x + m12*y + e
    const m12 = (Vx * ux - Ux * vx) / d;
    const m21 = (Uy * vy - Vy * uy) / d;   // y' = m21*x + m22*y + f
    const m22 = (Vy * ux - Uy * vx) / d;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(A[2], A[3]); ctx.lineTo(B[2], B[3]); ctx.lineTo(C[2], C[3]);
    ctx.closePath(); ctx.clip();
    // Canvas transform(a,b,c,d,e,f): x'=a*x+c*y+e, y'=b*x+d*y+f.
    ctx.transform(m11, m21, m12, m22,
      A[2] - m11 * A[0] - m12 * A[1], A[3] - m21 * A[0] - m22 * A[1]);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    tri(V[j][i], V[j][i + 1], V[j + 1][i]);
    tri(V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]);
  }
}
