import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '..', 'public', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const HEADERS = {
  'User-Agent': 'SolomeoMaisonBuilder/1.0 (https://example.com; educational 3d web project)',
};

async function tryCommonsVideo(queries) {
  for (const q of queries) {
    try {
      const api = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q + ' filetype:video')}&gsrlimit=12&prop=videoinfo&viprop=url|size|mime|dimensions&format=json`;
      const res = await fetch(api, { headers: HEADERS });
      if (!res.ok) continue;
      const data = await res.json();
      const pages = Object.values(data?.query?.pages || {});
      const vids = pages
        .map((p) => {
          const vi = p.videoinfo?.[0];
          if (!vi) return null;
          if (!['video/webm', 'video/mp4', 'video/ogg'].includes(vi.mime)) return null;
          if (!vi.url) return null;
          if ((vi.size || 0) > 25_000_000 || (vi.size || 0) < 200_000) return null;
          if ((vi.width || 0) < 640) return null;
          return { title: p.title, url: vi.url, size: vi.size, mime: vi.mime, w: vi.width, h: vi.height };
        })
        .filter(Boolean)
        .sort((a, b) => a.size - b.size);

      console.log(`[search] "${q}" -> ${vids.length} candidates`);
      for (const v of vids.slice(0, 3)) {
        try {
          console.log(`[trying] ${v.title} (${(v.size / 1e6).toFixed(1)} MB, ${v.w}x${v.h}, ${v.mime})`);
          const vr = await fetch(v.url, { headers: HEADERS, redirect: 'follow' });
          if (!vr.ok) continue;
          const buf = Buffer.from(await vr.arrayBuffer());
          const ext = v.mime === 'video/mp4' ? 'mp4' : v.mime === 'video/webm' ? 'webm' : 'ogv';
          const outPath = path.join(assetsDir, `atelier_film.${ext}`);
          fs.writeFileSync(outPath, buf);
          console.log(`[ok] Saved ${outPath} (${(buf.length / 1e6).toFixed(2)} MB)`);
          return { file: `atelier_film.${ext}`, title: v.title };
        } catch (e) {
          console.log(`[retry] ${e.message}`);
        }
      }
    } catch (e) {
      console.log(`[err] ${q}: ${e.message}`);
    }
  }
  return null;
}

async function tryMixkitVideo() {
  // Try well-known free stock MP4 pages from Mixkit (no auth)
  const urls = [
    'https://assets.mixkit.co/videos/preview/mixkit-hands-of-a-tailor-working-on-a-garment-41764-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-tailor-sewing-fabric-with-a-sewing-machine-41765-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-fabric-flowing-in-the-wind-42209-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-white-fabric-moving-softly-in-the-wind-2246-large.mp4',
    'https://assets.mixkit.co/videos/preview/mixkit-silk-fabric-waving-in-the-air-40693-large.mp4',
  ];
  for (const url of urls) {
    try {
      const r = await fetch(url, { headers: HEADERS, redirect: 'follow' });
      console.log(`[mixkit] ${r.status} ${url}`);
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 200_000) {
          const outPath = path.join(assetsDir, 'atelier_film.mp4');
          fs.writeFileSync(outPath, buf);
          console.log(`[ok] Saved atelier_film.mp4 (${(buf.length / 1e6).toFixed(2)} MB)`);
          return { file: 'atelier_film.mp4', url };
        }
      }
    } catch (e) {
      console.log(`[mixkit-err] ${e.message}`);
    }
  }
  return null;
}

async function main() {
  const mk = await tryMixkitVideo();
  if (mk) return;
  const cm = await tryCommonsVideo([
    'weaving loom silk',
    'tailor sewing suit',
    'tuscany hills drone',
    'cashmere wool yarn',
    'italy village sunset',
  ]);
  if (!cm) {
    console.log('[none] No remote video downloaded; will craft bespoke ffmpeg Ken-Burns editorial film mp4 from our local high-res Solomeo & tailoring assets!');
  }
}

main();
