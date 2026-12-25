import * as THREE from 'three';

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function fbm(x: number, y: number): number {
  let v = 0;
  let amp = 0.5;
  let fx = x;
  let fy = y;
  for (let i = 0; i < 4; i++) {
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const dx = fx - ix;
    const dy = fy - iy;
    const ux = dx * dx * (3 - 2 * dx);
    const uy = dy * dy * (3 - 2 * dy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    v += amp * (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy);
    fx *= 2.02;
    fy *= 2.03;
    amp *= 0.5;
  }
  return v;
}

/** Sobel heightfield -> tangent-space normal map for true PBR relief lighting */
function heightCanvasToNormalCanvas(src: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const sctx = src.getContext('2d')!;
  const sdata = sctx.getImageData(0, 0, w, h).data;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(w, h);
  const dst = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return sdata[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const dz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function makeTex(canvas: HTMLCanvasElement, rx = 1, ry = 1, srgb = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Full PBR dark Venetian lime-plaster wall (albedo + normal + displacement + roughness + AO) */
export function createVenetianWallTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  displacementMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
} {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const htx = h.getContext('2d')!;

  const r = document.createElement('canvas');
  r.width = size;
  r.height = size;
  const rtx = r.getContext('2d')!;

  const ao = document.createElement('canvas');
  ao.width = size;
  ao.height = size;
  const aotx = ao.getContext('2d')!;

  ctx.fillStyle = '#22242a';
  ctx.fillRect(0, 0, size, size);
  htx.fillStyle = '#808080';
  htx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#b8b8b8';
  rtx.fillRect(0, 0, size, size);
  aotx.fillStyle = '#f2f2f2';
  aotx.fillRect(0, 0, size, size);

  // Subtle multi-layered lime-trowel plaster relief
  for (let i = 0; i < 420; i++) {
    const x = hash2(i, 1.3) * size;
    const y = hash2(i, 7.9) * size;
    const rad = 26 + hash2(i, 3.1) * 96;
    const tone = fbm(x * 0.015, y * 0.015);
    const base = Math.round(28 + tone * 34);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, `rgba(${base + 4},${base + 5},${base + 11},0.22)`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    const hv = Math.round(98 + tone * 68);
    const hg = htx.createRadialGradient(x, y, 0, x, y, rad * 0.85);
    hg.addColorStop(0, `rgba(${hv},${hv},${hv},0.22)`);
    hg.addColorStop(1, 'rgba(128,128,128,0)');
    htx.fillStyle = hg;
    htx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    const rv = Math.round(145 + (1 - tone) * 78);
    const rg = rtx.createRadialGradient(x, y, 0, x, y, rad);
    rg.addColorStop(0, `rgba(${rv},${rv},${rv},0.2)`);
    rg.addColorStop(1, 'rgba(184,184,184,0)');
    rtx.fillStyle = rg;
    rtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Subtle recessed architectural vertical paneling seams with baked ambient occlusion darkening
  for (const sx of [0, 256]) {
    ctx.fillStyle = 'rgba(8, 9, 12, 0.65)';
    ctx.fillRect(sx, 0, 3, size);
    htx.fillStyle = '#383838';
    htx.fillRect(sx, 0, 4, size);

    const aog = aotx.createLinearGradient(sx - 18, 0, sx + 22, 0);
    aog.addColorStop(0, 'rgba(255,255,255,0)');
    aog.addColorStop(0.5, 'rgba(110,110,110,0.65)');
    aog.addColorStop(1, 'rgba(255,255,255,0)');
    aotx.fillStyle = aog;
    aotx.fillRect(sx - 18, 0, 40, size);
  }

  const norm = heightCanvasToNormalCanvas(h, 2.2);
  return {
    map: makeTex(c, 5, 2, true),
    normalMap: makeTex(norm, 5, 2),
    displacementMap: makeTex(h, 5, 2),
    roughnessMap: makeTex(r, 5, 2),
    aoMap: makeTex(ao, 5, 2),
  };
}

/** Full PBR dark smoked-walnut herringbone parquet with per-tile color/roughness variation */
export function createHerringboneWalnutTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const htx = h.getContext('2d')!;

  const r = document.createElement('canvas');
  r.width = size;
  r.height = size;
  const rtx = r.getContext('2d')!;

  const ao = document.createElement('canvas');
  ao.width = size;
  ao.height = size;
  const aotx = ao.getContext('2d')!;

  ctx.fillStyle = '#24180f';
  ctx.fillRect(0, 0, size, size);
  htx.fillStyle = '#383838';
  htx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#707070';
  rtx.fillRect(0, 0, size, size);
  aotx.fillStyle = '#d8d8d8';
  aotx.fillRect(0, 0, size, size);

  const pw = 128;
  const ph = 32;

  for (let row = -2; row < size / ph + 3; row++) {
    for (let col = -2; col < size / pw + 3; col++) {
      // Deterministic per-tile color variation (luminance + warm/cool walnut shift!)
      const s1 = hash2(col * 5 + 17, row * 11 + 3);
      const s2 = hash2(col * 13 + 7, row * 3 + 29);
      const shade = 0.68 + s1 * 0.62;
      const rv = Math.round((102 + (s2 - 0.5) * 26) * shade);
      const gv = Math.round((70 + (s2 - 0.5) * 16) * shade);
      const bv = Math.round((46 + (s2 - 0.5) * 12) * shade);
      const x = col * pw + (row % 2 === 0 ? 0 : pw / 2);
      const y = row * ph;

      ctx.fillStyle = `rgb(${rv},${gv},${bv})`;
      ctx.fillRect(x + 1.5, y + 1.5, pw - 3, ph - 3);

      // Grain streaks
      for (let g = 0; g < 6; g++) {
        const gy = y + 4 + (g / 6) * (ph - 8);
        ctx.strokeStyle =
          g % 2 === 0
            ? `rgba(22, 14, 8, ${0.22 + hash2(col + g, row) * 0.2})`
            : `rgba(168, 124, 82, ${0.12 + hash2(row, col + g) * 0.14})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(x + 2, gy);
        ctx.bezierCurveTo(x + pw * 0.35, gy + 2.5, x + pw * 0.7, gy - 2, x + pw - 2, gy);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(14, 9, 5, 0.78)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, pw, ph);

      const hv = Math.round(145 + s1 * 48);
      htx.fillStyle = `rgb(${hv},${hv},${hv})`;
      htx.fillRect(x + 2, y + 2, pw - 4, ph - 4);

      const rgh = Math.round(58 + s2 * 64);
      rtx.fillStyle = `rgb(${rgh},${rgh},${rgh})`;
      rtx.fillRect(x + 1.5, y + 1.5, pw - 3, ph - 3);

      aotx.fillStyle = '#fafafa';
      aotx.fillRect(x + 3, y + 3, pw - 6, ph - 6);
      aotx.strokeStyle = '#686868';
      aotx.lineWidth = 3;
      aotx.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
    }
  }

  const norm = heightCanvasToNormalCanvas(h, 2.8);
  return {
    map: makeTex(c, 3.2, 12, true),
    normalMap: makeTex(norm, 3.2, 12),
    roughnessMap: makeTex(r, 3.2, 12),
    aoMap: makeTex(ao, 3.2, 12),
  };
}

/** Veined semi-transparent Nero Marquina marble alpha/color overlay resting over real-time Planar Reflector! */
export function createNeroMarquinaOverlayTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Semi-transparent obsidian stone so the real-time Reflector shines cleanly underneath!
  ctx.fillStyle = 'rgba(9, 10, 13, 0.56)';
  ctx.fillRect(0, 0, w, h);

  // Subtle large stone slab grid seams
  ctx.strokeStyle = 'rgba(4, 4, 6, 0.55)';
  ctx.lineWidth = 3;
  for (let y = 0; y < h; y += 256) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();

  // Organic champagne & gold marble mineral veining
  for (let i = 0; i < 42; i++) {
    const startX = hash2(i, 2.1) * w;
    const startY = hash2(i, 5.4) * h;
    ctx.strokeStyle =
      i % 3 === 0 ? 'rgba(218, 188, 132, 0.24)' : 'rgba(235, 226, 210, 0.14)';
    ctx.lineWidth = 0.8 + hash2(i, 8.2) * 2.2;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    let px = startX;
    let py = startY;
    for (let s = 0; s < 14; s++) {
      px += (hash2(i * 20 + s, 1.7) - 0.35) * 90;
      py += (hash2(i * 20 + s, 6.3) - 0.5) * 110;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  return makeTex(c, 1, 6, true);
}

/** Warm aged Umbrian ashlar limestone PBR textures for the vaulted cloister piers, arches & walls */
export function createCloisterStoneTextures(repeatX = 2, repeatY = 2): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const h = document.createElement('canvas');
  h.width = size;
  h.height = size;
  const htx = h.getContext('2d')!;

  const r = document.createElement('canvas');
  r.width = size;
  r.height = size;
  const rtx = r.getContext('2d')!;

  const ao = document.createElement('canvas');
  ao.width = size;
  ao.height = size;
  const aotx = ao.getContext('2d')!;

  // Warm shadowed mortar bed
  ctx.fillStyle = '#4e4439';
  ctx.fillRect(0, 0, size, size);
  htx.fillStyle = '#383838';
  htx.fillRect(0, 0, size, size);
  rtx.fillStyle = '#e0e0e0';
  rtx.fillRect(0, 0, size, size);
  aotx.fillStyle = '#888888';
  aotx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;
  const gap = 5;

  for (let row = 0; row < rows; row++) {
    const off = row % 2 === 0 ? 0 : cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const bx = col * cw + off + gap / 2;
      const by = row * rh + gap / 2;
      const bw = cw - gap;
      const bh = rh - gap;

      const s1 = hash2(col * 7 + 13, row * 11 + 5);
      const s2 = hash2(col * 17 + 3, row * 5 + 23);
      const baseR = Math.round(134 + s1 * 38 + (s2 - 0.5) * 14);
      const baseG = Math.round(118 + s1 * 34 + (s2 - 0.5) * 12);
      const baseB = Math.round(98 + s1 * 28 + (s2 - 0.5) * 10);

      ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
      ctx.fillRect(bx, by, bw, bh);

      // Soft stone bevel highlight & bottom darkening
      const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
      grad.addColorStop(0, 'rgba(255, 244, 222, 0.14)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(28, 22, 16, 0.24)');
      ctx.fillStyle = grad;
      ctx.fillRect(bx, by, bw, bh);

      // Organic travertine sedimentary striations & pitting
      for (let i = 0; i < 42; i++) {
        const vx = bx + hash2(row * 90 + col * 19 + i, 1.3) * bw;
        const vy = by + hash2(row * 90 + col * 19 + i, 4.7) * bh;
        const vw = 12 + hash2(i, row + col) * 76;
        const vh = 1 + hash2(i + 5, row) * 3.2;
        const dark = hash2(i, col * 3 + row) > 0.48;
        ctx.fillStyle = dark ? 'rgba(54, 44, 34, 0.16)' : 'rgba(232, 218, 194, 0.12)';
        ctx.fillRect(vx, vy, Math.min(vw, bx + bw - vx), vh);
      }

      const hv = Math.round(148 + s1 * 56);
      htx.fillStyle = `rgb(${hv},${hv},${hv})`;
      htx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);

      const rv = Math.round(168 + s2 * 54);
      rtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rtx.fillRect(bx, by, bw, bh);

      aotx.fillStyle = '#f8f8f8';
      aotx.fillRect(bx + 6, by + 6, bw - 12, bh - 12);
    }
  }

  // Soft aged limestone cloud patina
  for (let i = 0; i < 200; i++) {
    const x = hash2(i, 3.3) * size;
    const y = hash2(i, 8.7) * size;
    const rad = 40 + hash2(i, 2.1) * 140;
    const n = fbm(i * 0.2, 1.5);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, n > 0.5 ? 'rgba(38, 30, 22, 0.11)' : 'rgba(226, 210, 182, 0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  const norm = heightCanvasToNormalCanvas(h, 2.6);
  return {
    map: makeTex(c, repeatX, repeatY, true),
    normalMap: makeTex(norm, repeatX, repeatY),
    roughnessMap: makeTex(r, repeatX, repeatY),
    aoMap: makeTex(ao, repeatX, repeatY),
  };
}

/** Semi-transparent warm waxed Roman limestone slab overlay resting above full-width Planar Reflector */
export function createTravertineFloorOverlayTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Base warm taupe-stone translucency so full-width stone arches & sunlit village reflect gracefully!
  ctx.fillStyle = 'rgba(72, 60, 48, 0.54)';
  ctx.fillRect(0, 0, size, size);

  const rows = 4;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const s = hash2(col * 9 + 1, row * 5 + 7);
      const r = Math.round(92 + s * 34);
      const g = Math.round(78 + s * 28);
      const b = Math.round(62 + s * 24);
      ctx.fillStyle = `rgba(${r},${g},${b},0.48)`;
      ctx.fillRect(col * cw + 2, row * rh + 2, cw - 4, rh - 4);
    }
  }

  // Large honed stone slab seams
  ctx.strokeStyle = 'rgba(28, 22, 16, 0.62)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    const p = i * (size / 4);
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
  }

  // Delicate natural stone mineral veins
  for (let i = 0; i < 64; i++) {
    const y = hash2(i, 4.1) * size;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(218, 196, 160, 0.14)' : 'rgba(42, 34, 24, 0.14)';
    ctx.lineWidth = 1 + hash2(i, 9.2) * 3.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.35, y + 18, size * 0.68, y - 16, size, y + 6);
    ctx.stroke();
  }

  return makeTex(c, 3, 9, true);
}

/** Fine woven cashmere knit bump texture for physical sheen garments */
export function createCashmereWeaveBump(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 6) {
      const v = Math.round(92 + hash2(x, y) * 78);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 4, 2);
    }
  }
  return makeTex(c, 6, 6);
}

/** Soft baked ambient-occlusion contact shadow decal texture projected under racks/tables/busts */
export function createContactShadowDecal(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.38)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Alpha-masked silver-green Umbrian olive leaf cluster card for InstancedMesh fractal trees */
export function createOliveFoliageAlphaTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Delicate dark twig spine
  ctx.strokeStyle = '#3b3326';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.94);
  ctx.quadraticCurveTo(size * 0.48, size * 0.5, size * 0.52, size * 0.12);
  ctx.stroke();

  // Layered narrow silver-green olive blades
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const x = size * (0.5 + (hash2(i, 2.2) - 0.5) * 0.46);
    const y = size * (0.86 - t * 0.72 + (hash2(i, 4.1) - 0.5) * 0.08);
    const ang = (hash2(i, 8.7) - 0.5) * 2.2;
    const rx = 28 + hash2(i, 1.4) * 18;
    const ry = 8 + hash2(i, 5.9) * 4;
    const light = hash2(i, 7.3);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle =
      light > 0.65
        ? 'rgba(132, 140, 106, 0.95)'
        : light > 0.3
          ? 'rgba(84, 94, 66, 0.96)'
          : 'rgba(48, 56, 38, 0.96)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft glowing golden dust mote sprite */
export function createGlowSprite(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 244, 214, 1.0)');
  grad.addColorStop(0.32, 'rgba(232, 198, 134, 0.52)');
  grad.addColorStop(1, 'rgba(201, 168, 106, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft warm additive amber cone draping down from brass picture lamps */
export function createLightConeTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255, 224, 168, 0.36)');
  grad.addColorStop(0.5, 'rgba(220, 178, 114, 0.14)');
  grad.addColorStop(1, 'rgba(180, 138, 82, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'destination-in';
  const h = ctx.createRadialGradient(size / 2, size * 0.1, 18, size / 2, size * 0.45, size * 0.56);
  h.addColorStop(0, 'rgba(255,255,255,1)');
  h.addColorStop(0.7, 'rgba(255,255,255,0.45)');
  h.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Fallback panoramic Umbria hills mural */
export function createFallbackRotundaMural(): THREE.CanvasTexture {
  const w = 2048;
  const h = 768;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.0, '#1d1a22');
  sky.addColorStop(0.42, '#8b7352');
  sky.addColorStop(0.68, '#d4b587');
  sky.addColorStop(1.0, '#1d1712');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Editorial fallback canvas plate */
export function createFallbackArtworkTexture(title: string, year: string, palette: string, idx: number): THREE.CanvasTexture {
  const w = 640;
  const h = 800;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const tones = [
    ['#54483c', '#1e1914', '#e8d9c0'],
    ['#3c3832', '#151311', '#d6c8b2'],
    ['#5e4934', '#221810', '#e4cfa8'],
  ];
  const [c1, c2, ink] = tones[idx % tones.length];
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.36, 40, w * 0.5, h * 0.5, h * 0.68);
  bg.addColorStop(0, c1);
  bg.addColorStop(1, c2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(201, 168, 106, 0.36)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(32, 32, w - 64, h - 64);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = '300 62px Georgia, serif';
  ctx.fillText(year, w / 2, h * 0.45);
  ctx.font = '400 20px Georgia, serif';
  ctx.fillText(title.toUpperCase().slice(0, 26), w / 2, h * 0.55);
  ctx.font = '300 12px sans-serif';
  ctx.fillText(palette.toUpperCase(), w / 2, h * 0.61);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
