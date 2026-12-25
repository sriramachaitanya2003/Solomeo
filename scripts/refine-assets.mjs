import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '..', 'public', 'assets');
const usedIds = new Set();

const HEADERS = {
  'User-Agent': 'SolomeoTributeBuilder/1.0 (https://example.com; educational webgl project)',
  Accept: 'image/jpeg,image/png,image/webp,*/*;q=0.8',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchCommons(query, destName, minW = 900) {
  const api = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=12&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1600&format=json`;
  const res = await fetch(api, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
  if (!res.ok) return false;
  const data = await res.json();
  const pages = Object.values(data?.query?.pages || {});
  const candidates = pages
    .map((p) => {
      const info = p.imageinfo?.[0];
      if (!info || !['image/jpeg', 'image/png'].includes(info.mime) || (info.width || 0) < minW) return null;
      return { title: p.title, url: info.thumburl || info.url, id: String(p.pageid) };
    })
    .filter((c) => c && !usedIds.has(c.id));

  for (const c of candidates.slice(0, 4)) {
    try {
      const imgRes = await fetch(c.url, { headers: HEADERS, redirect: 'follow' });
      if (!imgRes.ok) continue;
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length < 30000) continue;
      fs.writeFileSync(path.join(assetsDir, destName), buf);
      usedIds.add(c.id);
      console.log(`[ok-commons] ${destName} <- ${c.title} (${(buf.length / 1024).toFixed(0)} KB)`);
      return true;
    } catch {
      // next
    }
  }
  return false;
}

async function fetchUnsplash(query, destName, orientation, pickIndex = 0, w = 1400, commonsFallback = '') {
  await sleep(450);
  try {
    const api = `https://unsplash.com/napi/search/photos?query=${encodeURIComponent(query)}&per_page=15&orientation=${orientation}`;
    const res = await fetch(api, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const pool = (data?.results || []).filter(
      (r) => r?.urls?.regular && !r?.premium && !usedIds.has(r.id)
    );
    if (!pool.length) throw new Error(`No unused results for "${query}"`);

    const ordered = [...pool.slice(pickIndex), ...pool.slice(0, pickIndex)];
    for (const item of ordered.slice(0, 5)) {
      try {
        const url = `${item.urls.regular}${item.urls.regular.includes('?') ? '&' : '?'}w=${w}&q=86&fm=jpg&fit=crop`;
        const imgRes = await fetch(url, { headers: HEADERS, redirect: 'follow' });
        if (!imgRes.ok) continue;
        const buf = Buffer.from(await imgRes.arrayBuffer());
        if (buf.length < 25000) continue;
        fs.writeFileSync(path.join(assetsDir, destName), buf);
        usedIds.add(item.id);
        console.log(`[ok] ${destName} <- ${item.id} (${(buf.length / 1024).toFixed(0)} KB) "${(item.alt_description || '').slice(0, 65)}"`);
        return;
      } catch {
        // try next
      }
    }
  } catch (e) {
    console.log(`[unsplash-skip] ${destName}: ${e.message}`);
  }
  if (commonsFallback) {
    const ok = await fetchCommons(commonsFallback, destName, 900);
    if (ok) return;
  }
  console.log(`[warn] Could not replace ${destName}`);
}

async function main() {
  // Hero symmetrical arched Italian doorway at dusk / golden light
  await fetchUnsplash('symmetrical old wooden door stone arch italy architecture', 'solomeo_facade.jpg', 'landscape', 0, 1600, 'wooden door stone arch Italy');
  // Warm Umbria golden-hour hills panoramic fresco mood for the curved Oval Rotunda
  await fetchUnsplash('val dorcia tuscany rolling hills golden hour mist landscape', 'rotunda_mural.jpg', 'landscape', 0, 1800, 'Val d Orcia sunrise mist hills');
  // Warm neutral artisan wool/fabric hands (replacing bright red nails)
  await fetchUnsplash('tailor measuring beige wool fabric suit atelier hands', 'prologue_1978.jpg', 'landscape', 0, 1600, 'tailor hands fabric workshop');
  // Classic tailored menswear blazer
  await fetchUnsplash('classic brown wool suit jacket menswear portrait', 'look_02.jpg', 'portrait', 0, 1200, 'mens tailored wool blazer');
  // Timeless camel overcoat
  await fetchUnsplash('camel wool overcoat coat menswear classic fashion', 'look_03.jpg', 'portrait', 1, 1200, 'wool overcoat fashion');
  // Quiet-luxury beige trench coat
  await fetchUnsplash('minimalist beige trench coat woman street style', 'look_08.jpg', 'portrait', 2, 1200, 'beige trench coat fashion');
  // Earthy neutral vintage tailor workbench (no neon pink spools)
  await fetchUnsplash('bespoke tailor shears wool cloth dark wood table', 'look_11.jpg', 'portrait', 0, 1200, 'tailor scissors wool cloth');

  console.log('\nDone refining assets.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
