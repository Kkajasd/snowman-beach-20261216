// Snowman on His First Beach Job: The Melting Ice Cream Seller
// One original 1024x1024 picture, drawn programmatically with a tiny
// supersampling rasterizer (Node stdlib only) and written as a PNG to
// /output/entry.png.
//
// The gag: a proud snowman ice-cream seller on his first day at the beach.
// The umbrella shade stops just short of him, the sun blazes, one coal eye
// is sliding down his cheek, his carrot nose droops, meltwater drips off
// his twig fingers into a growing puddle — and he grins bravely, holding
// a triple-scoop cone high like nothing is wrong.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const W = 1024;
const SS = 2; // supersample factor for clean edges
const RW = W * SS;
const frame = new Float32Array(RW * RW * 3);

// ---------- deterministic rng (speckles, sparkles) ----------
let seed = 20261216;
function rnd() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

// ---------- colour helpers ----------
function hex(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function shade(c, f) {
  return [c[0] * f, c[1] * f, c[2] * f];
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------- rasterizer ----------
// fill(bbox, inside(x,y), colour(x,y), alpha) in design coordinates.
function fill(x0, y0, x1, y1, inside, colour, alpha = 1) {
  const px0 = Math.max(0, Math.floor(x0 * SS));
  const py0 = Math.max(0, Math.floor(y0 * SS));
  const px1 = Math.min(RW - 1, Math.ceil(x1 * SS));
  const py1 = Math.min(RW - 1, Math.ceil(y1 * SS));
  for (let py = py0; py <= py1; py++) {
    const y = (py + 0.5) / SS;
    let idx = (py * RW + px0) * 3;
    for (let px = px0; px <= px1; px++, idx += 3) {
      const x = (px + 0.5) / SS;
      if (!inside(x, y)) continue;
      const c = colour(x, y);
      if (alpha >= 1) {
        frame[idx] = c[0]; frame[idx + 1] = c[1]; frame[idx + 2] = c[2];
      } else {
        frame[idx] += (c[0] - frame[idx]) * alpha;
        frame[idx + 1] += (c[1] - frame[idx + 1]) * alpha;
        frame[idx + 2] += (c[2] - frame[idx + 2]) * alpha;
      }
    }
  }
}
const solid = (c) => () => c;

function ellipse(cx, cy, rx, ry, colour, alpha = 1, rot = 0) {
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const R = Math.max(rx, ry) + 2;
  fill(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cr + dy * sr) / rx;
    const v = (-dx * sr + dy * cr) / ry;
    return u * u + v * v <= 1;
  }, colour, alpha);
}
function circle(cx, cy, r, colour, alpha = 1) {
  ellipse(cx, cy, r, r, colour, alpha);
}
function inPoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function poly(pts, colour, alpha = 1) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
  }
  fill(x0 - 1, y0 - 1, x1 + 1, y1 + 1, (x, y) => inPoly(pts, x, y), colour, alpha);
}
// smooth closed blob through control points (Catmull-Rom)
function blob(pts, colour, alpha = 1) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let t = 0; t < 1; t += 0.08) {
      const t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  poly(out, colour, alpha);
}
function distSeg(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy || 1;
  let t = ((x - ax) * dx + (y - ay) * dy) / L2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + dx * t - x, ey = ay + dy * t - y;
  return Math.sqrt(ex * ex + ey * ey);
}
// thick stroked path (round caps/joins)
function stroke(pts, r, colour, alpha = 1) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) {
    x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
  }
  fill(x0 - r - 1, y0 - r - 1, x1 + r + 1, y1 + r + 1, (x, y) => {
    for (let i = 0; i < pts.length - 1; i++) {
      if (distSeg(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= r) return true;
    }
    return pts.length === 1 && Math.hypot(x - pts[0][0], y - pts[0][1]) <= r;
  }, colour, alpha);
}
// quadratic bezier sample points
function bez(p0, p1, p2, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
              u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return pts;
}
function rrect(x, y, w, h, r, colour, alpha = 1) {
  fill(x - 1, y - 1, x + w + 1, y + h + 1, (px, py) => {
    const cx = Math.max(x + r, Math.min(x + w - r, px));
    const cy = Math.max(y + r, Math.min(y + h - r, py));
    return Math.hypot(px - cx, py - cy) <= r && px >= x && px <= x + w && py >= y && py <= y + h;
  }, colour, alpha);
}
// soft shadow: concentric translucent ellipses
function softEllipse(cx, cy, rx, ry, colour, alpha) {
  for (let i = 6; i >= 1; i--) {
    const s = 0.72 + 0.07 * i;
    ellipse(cx, cy, rx * s, ry * s, solid(colour), alpha / 6);
  }
}
// teardrop (melt drip): round bottom, pointed top
function drip(cx, topY, len, w, colour, alpha = 1) {
  const pts = [];
  for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.15) {
    const t = Math.sin(a / 2);
    pts.push([cx + Math.sin(a) * w * (0.35 + 0.65 * t * t), topY + (1 - Math.cos(a)) / 2 * len]);
  }
  poly(pts, colour, alpha);
}

// ---------- palette ----------
const SKY_TOP = hex("#1fa8dd"), SKY_LOW = hex("#bdeef8");
const SEA_TOP = hex("#0e7fa8"), SEA_LOW = hex("#2ec4b6");
const SAND_TOP = hex("#ffe3a3"), SAND_LOW = hex("#f6b95c");
const SNOW_HI = hex("#ffffff"), SNOW_SH = hex("#d9edfb"), SNOW_DEEP = hex("#a9d2ee");
const MELT = hex("#a8dcf5"), MELT_HI = hex("#eaf8ff");
const RED = hex("#e63946"), CREAM = hex("#fff6e5");
const MINT = hex("#2ec4b6"), MINT_D = hex("#189a8c");
const BARK = hex("#7a4a21"), BARK_D = hex("#5d3717");
const INK = hex("#22303c");

// snow shading: light from the sun, top-right
function snowColour(cx, cy, rx, ry) {
  return (x, y) => {
    const u = (x - cx) / rx, v = (y - cy) / ry;
    const light = clamp01(0.62 + 0.55 * u - 0.45 * v); // bright top-right
    const rim = clamp01((Math.sqrt(u * u + v * v) - 0.72) / 0.28);
    let c = mix(SNOW_SH, SNOW_HI, light);
    c = mix(c, SNOW_DEEP, rim * (1 - light) * 0.55);
    return c;
  };
}

// ================= SKY =================
fill(0, 0, W, 560, () => true, (x, y) => mix(SKY_TOP, SKY_LOW, Math.pow(y / 560, 1.35)));

// per-pixel-alpha fill (smooth glows / washes without banding)
function fillA(x0, y0, x1, y1, colour, alphaFn) {
  const px0 = Math.max(0, Math.floor(x0 * SS));
  const py0 = Math.max(0, Math.floor(y0 * SS));
  const px1 = Math.min(RW - 1, Math.ceil(x1 * SS));
  const py1 = Math.min(RW - 1, Math.ceil(y1 * SS));
  for (let py = py0; py <= py1; py++) {
    const y = (py + 0.5) / SS;
    let idx = (py * RW + px0) * 3;
    for (let px = px0; px <= px1; px++, idx += 3) {
      const x = (px + 0.5) / SS;
      const a = alphaFn(x, y);
      if (a <= 0.001) continue;
      const c = colour(x, y);
      frame[idx] += (c[0] - frame[idx]) * a;
      frame[idx + 1] += (c[1] - frame[idx + 1]) * a;
      frame[idx + 2] += (c[2] - frame[idx + 2]) * a;
    }
  }
}

// sun with rays + glow (top-right, blazing)
const SUN = [848, 152];
fillA(SUN[0] - 420, SUN[1] - 420, SUN[0] + 420, SUN[1] + 420, solid(hex("#fff3b0")),
  (x, y) => 0.34 * Math.pow(clamp01(1 - Math.hypot(x - SUN[0], y - SUN[1]) / 420), 2));
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2 + 0.26;
  const a1 = a - 0.105, a2 = a + 0.105;
  const rIn = 104, rOut = i % 2 ? 158 : 182;
  poly([
    [SUN[0] + Math.cos(a1) * rIn, SUN[1] + Math.sin(a1) * rIn],
    [SUN[0] + Math.cos(a) * rOut, SUN[1] + Math.sin(a) * rOut],
    [SUN[0] + Math.cos(a2) * rIn, SUN[1] + Math.sin(a2) * rIn],
  ], solid(hex("#ffd23f")));
}
circle(SUN[0], SUN[1], 98, (x, y) => mix(hex("#ffe66d"), hex("#ffb703"), clamp01(Math.hypot(x - SUN[0] + 30, y - SUN[1] + 30) / 150)));
circle(SUN[0] - 34, SUN[1] - 36, 30, solid(hex("#fff6c9")), 0.8);

// clouds (puffy blobs with a soft blue underside)
function cloud(cx, cy, s) {
  const puffs = [[-70, 14, 46], [-28, -16, 58], [26, -22, 64], [72, 10, 48], [0, 20, 66]];
  for (const [dx, dy, r] of puffs) circle(cx + dx * s, cy + (dy + 12) * s, r * s, solid(hex("#cdeefb")));
  for (const [dx, dy, r] of puffs) circle(cx + dx * s, cy + dy * s, r * s, solid(hex("#ffffff")));
  ellipse(cx, cy + 26 * s, 105 * s, 26 * s, solid(hex("#ffffff")));
}
cloud(196, 138, 1.05);
cloud(552, 84, 0.62);
cloud(96, 318, 0.55);

// distant birds
for (const [bx, by, s] of [[352, 196, 1], [420, 238, 0.75], [300, 262, 0.6]]) {
  stroke(bez([bx - 22 * s, by], [bx - 8 * s, by - 13 * s], [bx, by - 2 * s]), 3.4 * s, solid(hex("#14607e")));
  stroke(bez([bx, by - 2 * s], [bx + 8 * s, by - 13 * s], [bx + 22 * s, by]), 3.4 * s, solid(hex("#14607e")));
}

// ================= SEA =================
fill(0, 552, W, 722, () => true, (x, y) => mix(SEA_TOP, SEA_LOW, (y - 552) / 170));
// sun glitter path on the water
for (let i = 0; i < 90; i++) {
  const gy = 562 + rnd() * 140;
  const spread = 30 + (gy - 552) * 0.85;
  const gx = SUN[0] - 60 + (rnd() - 0.5) * 2 * spread;
  const len = 10 + rnd() * 30;
  stroke([[gx - len / 2, gy], [gx + len / 2, gy]], 2.6, solid(hex("#fff7cf")), 0.35 + rnd() * 0.45);
}
// wave scallops
for (let row = 0; row < 3; row++) {
  const wy = 592 + row * 44;
  for (let x = -30 + row * 46; x < W + 40; x += 118) {
    stroke(bez([x, wy], [x + 30, wy - 13], [x + 60, wy]), 4, solid(hex("#bff3ec")), 0.55);
  }
}
// little sailboat, far left
poly([[118, 636], [196, 636], [178, 658], [132, 658]], solid(hex("#8a4b2a")));
stroke([[156, 636], [156, 566]], 4, solid(BARK_D));
poly([[162, 570], [162, 630], [200, 630]], solid(CREAM));
poly([[150, 578], [150, 630], [120, 630]], solid(hex("#ff8fa3")));
ellipse(157, 664, 52, 7, solid(hex("#ffffff")), 0.5);

// ================= SAND =================
fill(0, 712, W, W, () => true, (x, y) => {
  const wet = clamp01((748 - y) / 36);
  return mix(mix(SAND_TOP, SAND_LOW, (y - 712) / 312), hex("#f2cf8f"), wet * 0.7);
});
// foam edge where sea meets sand
for (let x = -40; x < W + 60; x += 92) {
  ellipse(x + 40, 716, 58, 13, solid(hex("#ffffff")), 0.85);
}
ellipse(512, 726, 560, 12, solid(hex("#ffffff")), 0.45);
// sand speckles
for (let i = 0; i < 700; i++) {
  const sx = rnd() * W, sy = 742 + rnd() * 272;
  circle(sx, sy, 1.6 + rnd() * 2.2, solid(rnd() > 0.5 ? hex("#e8a94e") : hex("#ffe9bb")), 0.55);
}
// wet footprints that turn into drips, trailing in from bottom-left
for (let i = 0; i < 6; i++) {
  const fx = 96 + i * 52, fy = 1006 - i * 30;
  const off = i % 2 ? 17 : -17;
  ellipse(fx + off, fy, 13 - i * 0.8, 19 - i, solid(hex("#38a8dd")), 0.8, 0.5);
  ellipse(fx + off - 3, fy - 5, 5, 8, solid(MELT_HI), 0.7, 0.5);
}

// ================= UMBRELLA (shade stops short of him) =================
softEllipse(206, 922, 205, 40, hex("#b96a2e"), 0.34); // shade patch
stroke([[218, 916], [206, 352]], 9, solid(hex("#a9713d")));
stroke([[218, 916], [206, 352]], 4, solid(hex("#c98d52")));
circle(206, 300, 13, solid(RED)); // finial
{
  const cx = 206, cy = 392, rx = 272, ry = 158;
  const dome = (x, y) => {
    const u = (x - cx) / rx, v = (y - cy) / ry;
    return u * u + v * v <= 1 && y <= cy + 6;
  };
  fill(cx - rx, cy - ry, cx + rx, cy + 8, dome, (x, y) => {
    const ang = Math.atan2((cy - y) / ry, (x - cx) / rx); // 0..pi
    const stripe = Math.floor((ang / Math.PI) * 9);
    const base = stripe % 2 ? CREAM : RED;
    const light = clamp01(0.97 + 0.09 * ((x - cx) / rx) - 0.04 * ((y - (cy - ry)) / ry));
    return shade(base, light);
  });
  // scalloped rim
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const sx = cx - rx + 30 + t * (2 * rx - 60);
    circle(sx, cy + 4, 31, solid(i % 2 ? RED : CREAM));
  }
  // re-cover rim tops so scallops hang below the dome edge only
  fill(cx - rx, cy - ry, cx + rx, cy + 2, dome, (x, y) => {
    const ang = Math.atan2((cy - y) / ry, (x - cx) / rx);
    const stripe = Math.floor((ang / Math.PI) * 9);
    const base = stripe % 2 ? CREAM : RED;
    const light = clamp01(0.97 + 0.09 * ((x - cx) / rx) - 0.04 * ((y - (cy - ry)) / ry));
    return shade(base, light);
  });
}

circle(206, 392, 11, solid(CREAM)); // canopy hub
circle(206, 392, 5, solid(RED));

// ================= ICE-CREAM CART (right) =================
softEllipse(812, 948, 196, 34, hex("#b96a2e"), 0.4);
// awning posts + canopy
stroke([[688, 760], [688, 612]], 7, solid(BARK));
stroke([[936, 760], [936, 612]], 7, solid(BARK));
{
  const cx = 812, cy = 616, rx = 168, ry = 66;
  fill(cx - rx, cy - ry, cx + rx, cy + 4, (x, y) => {
    const u = (x - cx) / rx, v = (y - cy) / ry;
    return u * u + v * v <= 1 && y <= cy + 2;
  }, (x) => {
    const stripe = Math.floor(((x - (cx - rx)) / (2 * rx)) * 8);
    return stripe % 2 ? CREAM : MINT;
  });
  for (let i = 0; i < 8; i++) {
    const sx = cx - rx + 21 + i * 42;
    circle(sx, cy + 2, 21, solid(i % 2 ? MINT : CREAM));
  }
  fill(cx - rx, cy - ry, cx + rx, cy, (x, y) => {
    const u = (x - cx) / rx, v = (y - cy) / ry;
    return u * u + v * v <= 1 && y <= cy - 2;
  }, (x) => {
    const stripe = Math.floor(((x - (cx - rx)) / (2 * rx)) * 8);
    return shade(stripe % 2 ? CREAM : MINT, 1.02);
  });
}
// pennant flag on awning
stroke([[812, 556], [812, 508]], 4, solid(BARK_D));
poly([[812, 508], [812, 540], [862, 524]], solid(RED));
// cart body
rrect(664, 752, 296, 158, 26, (x, y) => mix(hex("#fffdf4"), hex("#ffe9c4"), (y - 752) / 158));
rrect(664, 752, 296, 34, 16, solid(MINT));
rrect(664, 858, 296, 52, 24, solid(MINT_D));
// big painted cone emblem on the cart front (no text, just the picture)
{
  const ex = 812, ey = 828;
  poly([[ex - 26, ey - 6], [ex + 26, ey - 6], [ex, ey + 52]], solid(hex("#e0a458")));
  stroke([[ex - 17, ey + 12], [ex + 12, ey + 34]], 3.5, solid(hex("#b97a33")));
  stroke([[ex + 17, ey + 12], [ex - 12, ey + 34]], 3.5, solid(hex("#b97a33")));
  circle(ex - 17, ey - 18, 19, solid(hex("#ff8fa3")));
  circle(ex + 17, ey - 18, 19, solid(hex("#8ce8c3")));
  circle(ex, ey - 36, 20, solid(hex("#fff3d6")));
  circle(ex, ey - 58, 8, solid(RED));
}
// glass case with tubs of scoops
rrect(688, 644, 248, 114, 20, solid(MINT_D));
rrect(692, 648, 240, 106, 18, solid(hex("#dff6fb")), 0.92);
{
  const flavours = ["#ff6b9d", "#3ddc97", "#ffd23f", "#b388ff", "#ff9f1c"];
  flavours.forEach((f, i) => {
    const tx = 722 + i * 46;
    rrect(tx - 19, 708, 38, 32, 6, solid(hex("#e8f2f5")));
    rrect(tx - 19, 708, 38, 9, 4, solid(hex("#b8cdd6")));
    circle(tx, 702, 21, solid(hex(f)));
    circle(tx - 7, 692, 7, solid(hex("#ffffff")), 0.55);
  });
}
stroke([[712, 664], [772, 736]], 10, solid(hex("#ffffff")), 0.5); // glass glint
stroke([[792, 664], [826, 712]], 7, solid(hex("#ffffff")), 0.4);
// cone holder with spare cones on the counter (left end)
rrect(664, 716, 44, 40, 8, solid(hex("#c97b3f")));
for (let i = 0; i < 3; i++) {
  const kx = 676 + i * 13;
  poly([[kx - 9, 690], [kx + 9, 690], [kx, 724]], solid(hex("#e0a458")));
}
// wheels + leg
circle(726, 926, 40, solid(BARK_D));
circle(726, 926, 26, solid(hex("#c98d52")));
circle(726, 926, 10, solid(BARK_D));
circle(902, 926, 40, solid(BARK_D));
circle(902, 926, 26, solid(hex("#c98d52")));
circle(902, 926, 10, solid(BARK_D));

// ================= SNOWMAN =================
const SX = 500;
// puddle first (he stands in it)
softEllipse(548, 962, 232, 42, hex("#7fc7e8"), 0.5);
ellipse(548, 958, 208, 36, (x, y) => mix(hex("#bde9fb"), hex("#6fc3ea"), clamp01((y - 922) / 72)));
ellipse(470, 948, 92, 17, solid(MELT_HI), 0.75);
ellipse(636, 966, 66, 12, solid(MELT_HI), 0.55);
for (const [rx2, ry2] of [[120, 20], [168, 28]]) {
  stroke(bez([548 - rx2, 958], [548, 958 + ry2 * 1.7], [548 + rx2, 958], 40), 3.5, solid(hex("#ffffff")), 0.65);
}
// his shadow, thrown left away from the sun
softEllipse(428, 946, 168, 34, hex("#b96a2e"), 0.42);

// twig arms (behind body): left raised proudly, right drooping + dripping
function twigArm(pts, fingers) {
  stroke(pts, 11, solid(BARK));
  stroke(pts, 5, solid(hex("#96662f")));
  const hand = pts[pts.length - 1];
  for (const f of fingers) stroke([hand, f], 6.5, solid(BARK));
}
twigArm(bez([408, 648], [338, 590], [302, 492]), [[282, 452], [306, 446], [330, 458]]);
twigArm(bez([596, 652], [656, 704], [668, 786]), [[648, 818], [670, 826], [690, 812]]);

// body: base, belly, head — base slumping toward the sun
ellipse(SX + 6, 848, 162, 126, snowColour(SX + 6, 848, 162, 126));
ellipse(SX, 660, 114, 106, snowColour(SX, 660, 114, 106));
ellipse(SX + 4, 482, 93, 89, snowColour(SX + 4, 482, 93, 89));
// slump bulge on the sunny side of the base, merging into the puddle
blob([[596, 788], [664, 838], [676, 908], [624, 952], [548, 958], [560, 872]], snowColour(SX + 6, 848, 162, 126));
// neck shadow + belly shadow crescents
ellipse(SX + 2, 566, 62, 20, solid(SNOW_DEEP), 0.34);
ellipse(SX, 756, 92, 24, solid(SNOW_DEEP), 0.24);

// meltwater sheets running down his sunny side
function meltRun(x, y, len, w) {
  drip(x, y, len, w, solid(MELT), 0.85);
  drip(x - w * 0.3, y + len * 0.18, len * 0.62, w * 0.42, solid(MELT_HI), 0.9);
}
meltRun(578, 452, 128, 22);   // off his cheek
meltRun(606, 636, 150, 26);   // down the belly
meltRun(652, 812, 128, 28);   // off the slumping base into the puddle
meltRun(448, 420, 66, 11);    // a brave little one on the shady side too
// falling drips
for (const [dx, dy, s] of [[700, 848, 1], [716, 806, 0.8], [612, 612, 0.85], [664, 742, 0.7]]) {
  drip(dx, dy, 34 * s, 11 * s, solid(MELT), 0.95);
  circle(dx - 3 * s, dy + 24 * s, 3.4 * s, solid(MELT_HI));
}
// heat wiggles rising off him
for (const hx of [626, 664, 702]) {
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    pts.push([hx + Math.sin(t * Math.PI * 3) * 9, 612 - t * 196]);
  }
  stroke(pts, 5, solid(hex("#ffffff")), 0.38);
}

// coal buttons (the lower one is sliding)
circle(SX - 2, 632, 13, solid(INK));
circle(SX - 6, 627, 4, solid(hex("#ffffff")), 0.85);
circle(SX + 10, 700, 13, solid(INK));
circle(SX + 6, 695, 4, solid(hex("#ffffff")), 0.85);
meltRun(SX + 12, 706, 44, 8);

// bow tie (first day at work: dressed smart)
poly([[SX, 580], [SX - 46, 556], [SX - 46, 604]], solid(RED));
poly([[SX, 580], [SX + 46, 556], [SX + 46, 604]], solid(shade(RED, 0.88)));
circle(SX, 580, 13, solid(shade(RED, 0.78)));

// first-day name badge: cream disc, red star (no text needed)
circle(440, 618, 25, solid(hex("#fff6e5")));
{
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const r = i % 2 ? 7.5 : 16;
    pts.push([440 + Math.cos(a) * r, 622 + Math.sin(a) * r]);
  }
  poly(pts, solid(RED));
}

// ---- face: brave grin, one eye sliding ----
ellipse(446, 520, 24, 15, solid(hex("#ff9eb5")), 0.75); // cheeks
ellipse(562, 528, 24, 15, solid(hex("#ff9eb5")), 0.75);
// brows: raised, determined
stroke(bez([442, 450], [466, 436], [490, 448]), 7, solid(INK));
stroke(bez([522, 444], [546, 432], [568, 446]), 7, solid(INK));
// left eye, bright and proud
circle(466, 466, 13, solid(INK));
circle(461, 461, 4.5, solid(hex("#ffffff")));
// right eye, sliding down his cheek with a melt trail
stroke([[536, 450], [539, 480]], 9, solid(MELT), 0.8);
circle(541, 490, 13, solid(INK));
circle(536, 485, 4.5, solid(hex("#ffffff")));
// carrot nose, long and drooping in the heat (below the sliding eye)
blob([[498, 494], [552, 514], [606, 542], [610, 554], [558, 546], [508, 528], [496, 512]], (x) =>
  mix(hex("#ff9a4d"), hex("#e85d04"), clamp01((x - 498) / 112)));
stroke([[528, 506], [532, 532]], 4.5, solid(hex("#c24e02")), 0.85);
stroke([[560, 522], [562, 544]], 4.5, solid(hex("#c24e02")), 0.85);
ellipse(518, 506, 14, 6, solid(hex("#ffc38f")), 0.9, 0.35); // glossy top
drip(604, 548, 34, 10, solid(MELT), 0.95); // drip off the carrot tip
// big brave grin: wide shallow crescent, thin teeth band, tongue below
blob([[444, 522], [482, 512], [524, 518], [544, 532], [528, 554], [492, 564], [460, 552], [446, 538]], solid(hex("#7c2d3e")));
blob([[454, 523], [484, 516], [518, 520], [534, 531], [510, 534], [478, 532], [460, 530]], solid(hex("#ffffff"))); // teeth
stroke([[494, 518], [494, 533]], 3, solid(hex("#e8d8d8"))); // tooth gap
ellipse(494, 556, 24, 9, solid(hex("#ff8fa3"))); // tongue
// grin creases at the corners
stroke(bez([438, 510], [432, 522], [436, 534]), 4.5, solid(SNOW_DEEP));
stroke(bez([550, 522], [556, 534], [552, 546]), 4.5, solid(SNOW_DEEP));

// paper seller hat, tilted, with mint stripes
{
  const cx = SX - 6, cy = 408, rot = -0.14;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const local = (x, y) => {
    const dx = x - cx, dy = y - cy;
    return [dx * cr + dy * sr, -dx * sr + dy * cr];
  };
  // crown
  fill(cx - 130, cy - 90, cx + 130, cy + 60, (x, y) => {
    const [u, v] = local(x, y);
    return Math.abs(u) < 78 - Math.max(0, -v) * 0.38 && v < 16 && v > -54;
  }, (x, y) => {
    const [u, v] = local(x, y);
    if (v > -17) return RED; // hat band
    const stripe = Math.floor((u + 80) / 26);
    return stripe % 2 ? MINT : CREAM;
  });
  // brim
  fill(cx - 140, cy - 40, cx + 140, cy + 60, (x, y) => {
    const [u, v] = local(x, y);
    return (u / 104) ** 2 + ((v - 14) / 22) ** 2 <= 1;
  }, (x, y) => {
    const [u, v] = local(x, y);
    return shade(v > 18 ? hex("#f3e2c2") : CREAM, 1);
  });
  meltRun(cx + 96, cy + 22, 52, 10); // drip off the brim
}

// ---- the triple-scoop cone he holds high (also melting) ----
{
  const hx = 304, hy = 470; // hand
  poly([[hx - 40, hy - 66], [hx + 40, hy - 66], [hx + 4, hy + 26]], (x, y) =>
    mix(hex("#eda855"), hex("#cf8438"), clamp01((y - (hy - 66)) / 92)));
  for (let i = -2; i <= 2; i++) {
    stroke([[hx + i * 16 - 14, hy - 60], [hx + i * 7 + 12, hy + 8]], 3.5, solid(hex("#a96a2a")), 0.75);
    stroke([[hx + i * 16 + 14, hy - 60], [hx + i * 7 - 12, hy + 8]], 3.5, solid(hex("#a96a2a")), 0.75);
  }
  ellipse(hx, hy - 66, 42, 12, solid(hex("#f7c873")));
  // scoops: strawberry, mint, vanilla + cherry
  const scoops = [[hx, hy - 92, 46, "#ff8fa3"], [hx - 6, hy - 140, 40, "#8ce8c3"], [hx + 2, hy - 182, 34, "#fff3d6"]];
  for (const [sx2, sy2, r, col] of scoops) {
    circle(sx2, sy2, r, (x, y) => mix(hex(col), shade(hex(col), 0.82), clamp01((y - sy2 + r) / (2 * r))));
    circle(sx2 - r * 0.36, sy2 - r * 0.4, r * 0.22, solid(hex("#ffffff")), 0.65);
    // drippy scoop edge
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.15 + i * 0.175);
      circle(sx2 + Math.cos(a) * r * 0.92, sy2 + Math.sin(a) * r * 0.92, r * 0.2, solid(shade(hex(col), 0.94)));
    }
  }
  drip(hx + 40, hy - 96, 58, 11, solid(hex("#ff6b9d")), 0.95); // strawberry drip down the cone
  stroke(bez([hx + 2, hy - 214], [hx + 16, hy - 238], [hx + 30, hy - 244]), 4, solid(BARK_D));
  circle(hx + 2, hy - 208, 13, solid(RED));
  circle(hx - 3, hy - 213, 4.5, solid(hex("#ffffff")), 0.9);
  // twig fingers wrapped round the cone
  stroke(bez([hx - 34, hy - 34], [hx - 6, hy - 18], [hx + 22, hy - 30]), 7, solid(BARK));
  stroke(bez([hx - 28, hy - 12], [hx, hy + 2], [hx + 18, hy - 8]), 7, solid(BARK));
}

// sweat / melt drops flying off his head
for (const [dx, dy, s, a] of [[398, 420, 1, -0.7], [612, 404, 0.85, 0.7], [428, 372, 0.7, -0.4]]) {
  ellipse(dx, dy, 10 * s, 16 * s, solid(MELT), 0.95, a);
  circle(dx - 3 * s, dy - 5 * s, 3.2 * s, solid(MELT_HI));
}

// ================= FOREGROUND CHARM =================
// crab, bottom-left, waving a claw at the new seller
{
  const cx = 128, cy = 962;
  softEllipse(cx, cy + 26, 66, 14, hex("#b96a2e"), 0.4);
  for (const s of [-1, 1]) {
    stroke(bez([cx + s * 34, cy + 12], [cx + s * 62, cy + 26], [cx + s * 78, cy + 16]), 7, solid(hex("#d64541")));
    stroke(bez([cx + s * 30, cy + 20], [cx + s * 54, cy + 38], [cx + s * 72, cy + 34]), 7, solid(hex("#d64541")));
  }
  ellipse(cx, cy, 46, 32, (x, y) => mix(hex("#ff7b6b"), hex("#d64541"), clamp01((y - cy + 32) / 64)));
  // raised claw
  stroke(bez([cx - 38, cy - 14], [cx - 66, cy - 44], [cx - 62, cy - 70]), 9, solid(hex("#d64541")));
  circle(cx - 64, cy - 82, 19, solid(hex("#ff7b6b")));
  poly([[cx - 64, cy - 82], [cx - 92, cy - 104], [cx - 76, cy - 66]], solid(hex("#ff7b6b")));
  // resting claw
  circle(cx + 58, cy - 26, 16, solid(hex("#ff7b6b")));
  poly([[cx + 58, cy - 26], [cx + 84, cy - 42], [cx + 70, cy - 12]], solid(hex("#ff7b6b")));
  // eye stalks + smile
  stroke([[cx - 14, cy - 26], [cx - 16, cy - 48]], 5, solid(hex("#d64541")));
  stroke([[cx + 14, cy - 26], [cx + 16, cy - 48]], 5, solid(hex("#d64541")));
  circle(cx - 16, cy - 54, 10, solid(hex("#ffffff")));
  circle(cx + 16, cy - 54, 10, solid(hex("#ffffff")));
  circle(cx - 14, cy - 52, 5, solid(INK));
  circle(cx + 18, cy - 52, 5, solid(INK));
  stroke(bez([cx - 13, cy + 2], [cx, cy + 12], [cx + 13, cy + 2]), 4.5, solid(hex("#8c2b28")));
  ellipse(cx - 26, cy + 2, 9, 6, solid(hex("#ffb3a7")), 0.8);
  ellipse(cx + 26, cy + 2, 9, 6, solid(hex("#ffb3a7")), 0.8);
}
// starfish
{
  const cx = 322, cy = 982;
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const r = i % 2 ? 17 : 40;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.82]);
  }
  blob(pts, solid(hex("#ff9f45")));
  for (let i = 0; i < 9; i++) {
    circle(cx + (rnd() - 0.5) * 44, cy + (rnd() - 0.5) * 34, 3.4, solid(hex("#e07b2a")), 0.8);
  }
}
// bucket + spade, bottom-right foreground
{
  const bx = 952, by = 952;
  softEllipse(bx, by + 52, 58, 13, hex("#b96a2e"), 0.4);
  poly([[bx - 42, by - 34], [bx + 42, by - 34], [bx + 32, by + 50], [bx - 32, by + 50]],
    (x) => mix(hex("#ff8fa3"), hex("#e85d7d"), clamp01((x - bx + 42) / 84)));
  ellipse(bx, by - 34, 42, 11, solid(hex("#ffd9a0"))); // sand in bucket
  ellipse(bx - 8, by - 42, 22, 12, solid(hex("#ffe3a3")));
  stroke(bez([bx - 42, by - 30], [bx, by - 86], [bx + 42, by - 30]), 6, solid(hex("#c94f6d")));
  // spade leaning on the bucket
  stroke([[bx - 58, by + 44], [bx - 30, by - 16]], 7, solid(MINT_D));
  blob([[bx - 44, by - 14], [bx - 14, by - 22], [bx - 18, by + 8], [bx - 42, by + 10]], solid(MINT));
}
// shells
for (const [sx3, sy3, col] of [[238, 892, "#ffb3c9"], [872, 1002, "#ffd6a5"], [92, 856, "#cdb4f6"]]) {
  ellipse(sx3, sy3, 17, 13, solid(hex(col)));
  for (let i = -2; i <= 2; i++) {
    stroke([[sx3, sy3 + 11], [sx3 + i * 7, sy3 - 11]], 2.6, solid(shade(hex(col), 0.78)), 0.8);
  }
}

// warm sunlight wash from the sun corner + gentle vignette (smooth alpha)
fillA(0, 0, W, W, solid(hex("#ffdf8e")),
  (x, y) => 0.13 * Math.pow(clamp01(1 - Math.hypot(x - SUN[0], y - SUN[1]) / 1250), 1.6));
fillA(0, 0, W, W, solid(hex("#7a3b12")),
  (x, y) => 0.16 * Math.pow(clamp01((Math.hypot(x - 512, y - 512) - 560) / 340), 2));

// ---------- downsample + PNG encode ----------
const out = new Uint8Array(W * W * 3);
for (let y = 0; y < W; y++) {
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      let idx = ((y * SS + dy) * RW + x * SS) * 3;
      for (let dx = 0; dx < SS; dx++, idx += 3) {
        r += frame[idx]; g += frame[idx + 1]; b += frame[idx + 2];
      }
    }
    const o = (y * W + x) * 3, n = SS * SS;
    out[o] = Math.max(0, Math.min(255, Math.round(r / n)));
    out[o + 1] = Math.max(0, Math.min(255, Math.round(g / n)));
    out[o + 2] = Math.max(0, Math.min(255, Math.round(b / n)));
  }
}

const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
// per-row filter choice (min sum of |signed byte|) then deflate
const raw = Buffer.alloc(W * (1 + W * 3));
for (let y = 0; y < W; y++) {
  const rowOff = y * W * 3;
  const prevOff = (y - 1) * W * 3;
  let bestType = 0, bestScore = Infinity, bestRow = null;
  for (let type = 0; type <= 4; type++) {
    const row = Buffer.alloc(W * 3);
    let score = 0;
    for (let i = 0; i < W * 3; i++) {
      const a = i >= 3 ? out[rowOff + i - 3] : 0;
      const b = y > 0 ? out[prevOff + i] : 0;
      const c = y > 0 && i >= 3 ? out[prevOff + i - 3] : 0;
      let pred = 0;
      if (type === 1) pred = a;
      else if (type === 2) pred = b;
      else if (type === 3) pred = (a + b) >> 1;
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      const v = (out[rowOff + i] - pred) & 0xff;
      row[i] = v;
      score += v < 128 ? v : 256 - v;
    }
    if (score < bestScore) { bestScore = score; bestType = type; bestRow = row; }
  }
  raw[y * (1 + W * 3)] = bestType;
  bestRow.copy(raw, y * (1 + W * 3) + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(W, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // truecolour RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outPath = process.env.ENTRY_OUT || "/output/entry.png";
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${W})`);
