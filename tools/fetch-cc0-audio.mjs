// Fetch curated royalty-free field recordings & SFX from SoundDino.com
// (no sign-up, free for commercial use) into assets/audio/*.mp3 + assets/audio/manifest.json.
// Run: node tools/fetch-cc0-audio.mjs

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const OUT = path.join(ROOT, 'assets', 'audio');
fs.mkdirSync(OUT, { recursive: true });

const TARGETS = [
  { id: 'wind_loop',   urls: ['https://sounddino.com/en/effects/wind/'],        prefer: /howl|storm|strong|blowing|wind/i, avoid: /chime|cartoon|anime|whoosh/i, minB: 35000, maxB: 450000, loop: true },
  { id: 'rain_loop',   urls: ['https://sounddino.com/en/effects/rain/'],        prefer: /heavy|steady|forest|rain/i,       avoid: /thunder|car|umbrella|roof|window/i, minB: 35000, maxB: 450000, loop: true },
  { id: 'thunder',     urls: ['https://sounddino.com/en/effects/thunder/'],     prefer: /thunder|roll|clap|rumble/i,       avoid: /rain.*long/i, minB: 15000, maxB: 320000, loop: false },
  { id: 'surf_loop',   urls: ['https://sounddino.com/en/effects/ocean/', 'https://sounddino.com/en/effects/sea/'], prefer: /wave|ocean|sea|shore|surf/i, avoid: /seagull|boat|ship/i, minB: 35000, maxB: 450000, loop: true },
  { id: 'fire_loop',   urls: ['https://sounddino.com/en/effects/fire/'],        prefer: /camp|crackle|hearth|wood|burn|fire/i, avoid: /alarm|truck|gun|shot|work|magic|ball/i, minB: 30000, maxB: 420000, loop: true },
  { id: 'step_snow',   urls: ['https://sounddino.com/en/effects/snow/', 'https://sounddino.com/en/effects/footsteps/'], prefer: /snow.*step|step.*snow|walk.*snow|crunch/i, avoid: /car|ski|avalanche/i, minB: 5000, maxB: 220000, loop: false },
  { id: 'step_gravel', urls: ['https://sounddino.com/en/effects/footsteps/'],   prefer: /gravel|dirt|earth|ground|forest|stone|walk/i, avoid: /heel|run|snow|wood|water/i, minB: 5000, maxB: 220000, loop: false },
  { id: 'step_mud',    urls: ['https://sounddino.com/en/effects/mud/', 'https://sounddino.com/en/effects/footsteps/'], prefer: /mud|puddle|wet|squelch|splash/i, avoid: /car/i, minB: 4000, maxB: 220000, loop: false },
  { id: 'step_wood',   urls: ['https://sounddino.com/en/effects/footsteps/'],   prefer: /wood|floor|plank|stair/i, avoid: /heel|run/i, minB: 5000, maxB: 220000, loop: false },
  { id: 'door_creak',  urls: ['https://sounddino.com/en/effects/door/'],        prefer: /creak|old|heavy|wood|open/i, avoid: /bell|knock|car|slam|buzzer/i, minB: 6000, maxB: 220000, loop: false },
  { id: 'tree_fall',   urls: ['https://sounddino.com/en/effects/tree/', 'https://sounddino.com/en/effects/wood/'], prefer: /fall|crash|break|crack|snap|tree/i, avoid: /bird|wind|saw/i, minB: 10000, maxB: 280000, loop: false },
  { id: 'raven_caw',   urls: ['https://sounddino.com/en/effects/crow/', 'https://sounddino.com/en/effects/raven/'], prefer: /crow|raven|caw|croak/i, avoid: /crowd/i, minB: 5000, maxB: 180000, loop: false },
  { id: 'wolf_howl',   urls: ['https://sounddino.com/en/effects/wolf/'],        prefer: /howl|wolf|lone/i, avoid: /growl|bite|bark/i, minB: 10000, maxB: 240000, loop: false },
  { id: 'quake',       urls: ['https://sounddino.com/en/effects/earthquake/', 'https://sounddino.com/en/effects/rumble/'], prefer: /quake|rumble|earth|deep/i, avoid: /alarm/i, minB: 18000, maxB: 320000, loop: false },
  { id: 'bell_toll',   urls: ['https://sounddino.com/en/effects/bell/'],        prefer: /church|deep|toll|gong|dark|bronze|bell/i, avoid: /door|bike|school|boxing|service|christmas|jingle/i, minB: 8000, maxB: 240000, loop: false },
];

async function listMp3s(pageUrl) {
  const r = await fetch(pageUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) return [];
  const html = await r.text();
  const rels = [...new Set(html.match(/\/mp3\/[0-9]+\/[a-z0-9_-]+\.mp3/gi) || [])];
  return rels.map((rel) => ({
    url: 'https://sounddino.com' + rel,
    slug: rel.split('/').pop().replace(/\.mp3$/i, '').replace(/[-_]+/g, ' '),
    page: pageUrl,
  }));
}

const manifest = [];
for (const t of TARGETS) {
  const dst = path.join(OUT, `${t.id}.mp3`);
  let all = [];
  for (const u of t.urls) {
    try { all.push(...await listMp3s(u)); } catch {}
  }
  const scored = all.map((c) => {
    let sc = 0;
    if (t.prefer.test(c.slug)) sc += 10;
    if (t.avoid && t.avoid.test(c.slug)) sc -= 30;
    return { ...c, sc };
  }).sort((a, b) => b.sc - a.sc);

  let picked = null;
  for (const cand of scored.slice(0, 10)) {
    try {
      const r = await fetch(cand.url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < t.minB || buf.length > t.maxB) continue;
      fs.writeFileSync(dst, buf);
      picked = { ...cand, bytes: buf.length };
      break;
    } catch {}
  }
  if (!picked && scored.length) {
    for (const cand of scored.slice(0, 5)) {
      try {
        const r = await fetch(cand.url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 3000 || buf.length > 900000) continue;
        fs.writeFileSync(dst, buf);
        picked = { ...cand, bytes: buf.length };
        break;
      } catch {}
    }
  }
  if (picked) {
    console.log(`  OK   ${t.id.padEnd(12)} <- "${picked.slug}" (${(picked.bytes / 1024).toFixed(0)} KB)`);
    manifest.push({ id: t.id, loop: t.loop, source: 'SoundDino (Royalty-Free)', title: picked.slug, url: picked.url, page: picked.page, bytes: picked.bytes });
  } else {
    console.log(`  MISS ${t.id} (candidates: ${all.length})`);
  }
}

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
const totalKB = manifest.reduce((s, m) => s + m.bytes, 0) / 1024;
console.log(`\nFetched ${manifest.length}/${TARGETS.length} audio files (${totalKB.toFixed(0)} KB total) into assets/audio/`);
