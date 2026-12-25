import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '..', 'public', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const HEADERS = {
  'User-Agent': 'SolomeoTributeBuilder/1.0 (https://example.com; educational webgl project)',
  Accept: 'image/jpeg,image/png,image/webp,*/*;q=0.8',
};

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function downloadFile(url, dest) {
  const res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 15000) throw new Error(`File too small (${buf.length} bytes): ${url}`);
  fs.writeFileSync(dest, buf);
  return buf.length;
}

/** Query Wikimedia Commons API for authentic Solomeo/Umbria photography */
async function fetchCommonsImage(query, destName, minWidth = 1000) {
  const api = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=12&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1600&format=json`;
  const data = await fetchJson(api);
  const pages = Object.values(data?.query?.pages || {});
  const candidates = pages
    .map((p) => {
      const info = p.imageinfo?.[0];
      if (!info) return null;
      if (!['image/jpeg', 'image/png'].includes(info.mime)) return null;
      if ((info.width || 0) < minWidth) return null;
      return { title: p.title, url: info.thumburl || info.url, w: info.width, h: info.height };
    })
    .filter(Boolean);

  if (!candidates.length) {
    console.log(`[miss] Commons: ${query}`);
    return false;
  }

  for (const c of candidates.slice(0, 4)) {
    try {
      const dest = path.join(assetsDir, destName);
      const bytes = await downloadFile(c.url, dest);
      console.log(`[ok] ${destName} <- ${c.title} (${(bytes / 1024).toFixed(0)} KB, ${c.w}x${c.h})`);
      return true;
    } catch (e) {
      console.log(`[retry] ${destName} ${c.title}: ${e.message}`);
    }
  }
  return false;
}

/** Fetch royalty-free editorial photography directly via Unsplash napi public search */
async function fetchUnsplashImage(query, destName, orientation = 'portrait') {
  const api = `https://unsplash.com/napi/search/photos?query=${encodeURIComponent(query)}&per_page=10&orientation=${orientation}`;
  const data = await fetchJson(api);
  const results = (data?.results || []).filter((r) => r?.urls?.regular && !r?.premium);
  for (const item of results.slice(0, 4)) {
    try {
      const url = item.urls.regular + (item.urls.regular.includes('?') ? '&' : '?') + 'w=1200&q=85&fm=jpg&fit=crop';
      const dest = path.join(assetsDir, destName);
      const bytes = await downloadFile(url, dest);
      console.log(`[ok] ${destName} <- unsplash "${query}" (${(bytes / 1024).toFixed(0)} KB)`);
      return true;
    } catch (e) {
      console.log(`[retry] ${destName}: ${e.message}`);
    }
  }
  return false;
}

async function main() {
  // 1. Authentic Solomeo / Umbria architectural photography from Wikimedia Commons
  await fetchCommonsImage('Teatro Cucinelli Solomeo', 'solomeo_facade.jpg', 900);
  await fetchCommonsImage('Solomeo Umbria panorama', 'prologue_1985.jpg', 1000);
  await fetchCommonsImage('Umbria hills olive grove sunset', 'rotunda_mural.jpg', 1200);

  // Fallback Unsplash for hero architectural/material plates if needed
  if (!fs.existsSync(path.join(assetsDir, 'solomeo_facade.jpg'))) {
    await fetchUnsplashImage('italian medieval stone archway door umbria', 'solomeo_facade.jpg', 'landscape');
  }
  if (!fs.existsSync(path.join(assetsDir, 'prologue_1985.jpg'))) {
    await fetchUnsplashImage('umbria italy medieval village hills sunrise', 'prologue_1985.jpg', 'landscape');
  }
  if (!fs.existsSync(path.join(assetsDir, 'rotunda_mural.jpg'))) {
    await fetchUnsplashImage('tuscany umbria rolling hills misty golden landscape', 'rotunda_mural.jpg', 'landscape');
  }

  // 2. Prologue textile & craftsmanship plates
  await fetchUnsplashImage('wool yarn knitting hands warm light artisan', 'prologue_1978.jpg', 'landscape');
  await fetchUnsplashImage('beige cashmere wool fabric texture folds close up', 'prologue_2026.jpg', 'landscape');

  // 3. Twelve curated Quiet Luxury fashion & atelier gallery plates (Brunello Cucinelli & Loro Piana aesthetic)
  const looks = [
    ['look_01.jpg', 'beige cable knit sweater minimalist fashion portrait'],
    ['look_02.jpg', 'mens beige tailored blazer suit editorial fashion'],
    ['look_03.jpg', 'camel wool overcoat luxury fashion editorial'],
    ['look_04.jpg', 'luxury cream cashmere cardigan knitwear woman editorial'],
    ['look_05.jpg', 'brown cashmere scarf wool shawl fabric texture draped'],
    ['look_06.jpg', 'mens grey wool tailored suit jacket minimalist dark'],
    ['look_07.jpg', 'cream linen suit menswear summer italy editorial'],
    ['look_08.jpg', 'beige trench coat woman minimalist fashion editorial'],
    ['look_09.jpg', 'brown suede loafers leather dress shoes luxury minimalist'],
    ['look_10.jpg', 'folded beige neutral wool sweaters stack minimalist'],
    ['look_11.jpg', 'tailor workshop scissors fabric sewing table vintage'],
    ['look_12.jpg', 'tan leather weekender travel bag luxury minimalist'],
  ];

  for (const [file, q] of looks) {
    try {
      await fetchUnsplashImage(q, file, 'portrait');
    } catch (e) {
      console.log(`[err] ${file}: ${e.message}`);
    }
  }

  // 4. Optional check: if we want a clean high-res portrait fallback from Wikimedia
  const files = fs.readdirSync(assetsDir).filter((f) => /\.(jpg|png|webp)$/i.test(f));
  console.log(`\nDone! ${files.length} curated assets saved to public/assets/.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
