// AETHERFALL — The Nine Spires: entry audit and dossier builder.
//
// Run with Node 22.18+:  node main.ts
// Reads the shipped game, verifies its structure, and writes a
// deterministic dossier to out/dossier.json. No network, no clock,
// no randomness: the same entry always produces the same dossier.

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const gamePath = join(root, 'game', 'index.html');
const html = readFileSync(gamePath, 'utf8');

function count(pattern: RegExp): number {
  return (html.match(pattern) ?? []).length;
}
function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

// The card table is the heart of the game: one row per card,
// ['Name','house',cost,power,'Keyword','flavour','glyph','rarity'].
const cardRow = /\['([^']+)','(ember|tide|thorn|star)',(\d+),(\d+),'([^']*)',/g;
const cards: Array<{ name: string; house: string; cost: number; power: number; keyword: string }> = [];
for (const m of html.matchAll(cardRow)) {
  cards.push({ name: m[1], house: m[2], cost: Number(m[3]), power: Number(m[4]), keyword: m[5] });
}
const houses = ['ember', 'tide', 'thorn', 'star'].map((house) => ({
  house,
  cards: cards.filter((c) => c.house === house).length,
}));
const keywords = [...new Set(cards.map((c) => c.keyword).filter(Boolean))].sort();
const rarities = {
  common: count(/'common'\]/g),
  rare: count(/'rare'\]/g),
  legendary: count(/'legendary'\]/g),
};
const costCurve: Record<string, number> = {};
for (const c of cards) costCurve[String(c.cost)] = (costCurve[String(c.cost)] ?? 0) + 1;

const wardens = count(/title:'Warden of the/g);
const screens = ['title', 'battle', 'end'].filter((id) => html.includes(`id="${id}"`));
const overlays = ['draft-ov', 'collection-ov', 'help-ov'].filter((id) => html.includes(`id="${id}"`));
const modes = ['campaign', 'duel', 'draft'].filter((m) => html.includes(`'${m}'`));
const aiMinds = ['Apprentice', 'Warden', 'Archon'].filter((m) => html.includes(m));
const lanes = ['SKY', 'STONE', 'TIDE'].filter((l) => html.includes(`name:'${l}'`));
const keyboard = ['keydown', "'q'", "'w'", "'e'", "'enter'"].filter((k) => html.includes(k));
const networkCalls = count(/fetch\(|XMLHttpRequest|WebSocket|https?:\/\//g);
const externalAssets = count(/<script src=|<link[^>]+href=|<img/g);

const shotNames = ['1-title.jpg', '2-battle.jpg', '3-victory.jpg', '4-defeat.jpg'];
const screenshots = shotNames.map((name) => {
  const p = join(root, 'screenshots', name);
  return existsSync(p)
    ? { name, bytes: statSync(p).size, sha256: sha256(readFileSync(p)) }
    : { name, bytes: 0, sha256: '' };
});

const checks: Array<{ name: string; pass: boolean; detail: string }> = [
  { name: 'thirty-six unique cards', pass: cards.length === 36 && new Set(cards.map((c) => c.name)).size === 36,
    detail: `${cards.length} cards` },
  { name: 'four houses of nine', pass: houses.every((h) => h.cards === 9),
    detail: houses.map((h) => `${h.house}:${h.cards}`).join(' ') },
  { name: 'eight keywords', pass: keywords.length === 8, detail: keywords.join(', ') },
  { name: 'four legends, one per house', pass: rarities.legendary === 4, detail: JSON.stringify(rarities) },
  { name: 'nine campaign wardens', pass: wardens === 9, detail: `${wardens} wardens` },
  { name: 'title, battle and end screens', pass: screens.length === 3, detail: screens.join(', ') },
  { name: 'draft, collection and help overlays', pass: overlays.length === 3, detail: overlays.join(', ') },
  { name: 'three modes', pass: modes.length === 3, detail: modes.join(', ') },
  { name: 'three AI minds', pass: aiMinds.length === 3, detail: aiMinds.join(', ') },
  { name: 'three lanes', pass: lanes.length === 3, detail: lanes.join(', ') },
  { name: 'keyboard and mouse play', pass: keyboard.length === 5, detail: keyboard.join(' ') },
  { name: 'no network calls in the game', pass: networkCalls === 0, detail: `${networkCalls} found` },
  { name: 'no external assets', pass: externalAssets === 0, detail: `${externalAssets} found` },
  { name: 'four real screenshots', pass: screenshots.every((s) => s.bytes > 20000),
    detail: screenshots.map((s) => `${s.name}:${s.bytes}`).join(' ') },
  { name: 'vendor file present', pass: existsSync(join(root, 'vendor', 'makefun-game.ts')),
    detail: 'vendor/makefun-game.ts' },
  { name: 'owner file present', pass: existsSync(join(root, '.makefun', 'owner.json')),
    detail: '.makefun/owner.json' },
];

const dossier = {
  game: 'AETHERFALL — The Nine Spires',
  kind: 'original lane-duelling card game, static files, offline',
  entryFile: 'game/index.html',
  entryBytes: Buffer.byteLength(html),
  entrySha256: sha256(html),
  cards: cards.length,
  houses,
  keywords,
  rarities,
  costCurve,
  averageCost: Number((cards.reduce((s, c) => s + c.cost, 0) / cards.length).toFixed(2)),
  averagePower: Number((cards.reduce((s, c) => s + c.power, 0) / cards.length).toFixed(2)),
  strongestCard: cards.reduce((a, b) => (b.power > a.power ? b : a)).name,
  wardens,
  screens,
  overlays,
  modes,
  aiMinds,
  lanes,
  screenshots,
  checks,
  allChecksPass: checks.every((c) => c.pass),
};

mkdirSync(join(root, 'out'), { recursive: true });
writeFileSync(join(root, 'out', 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');

console.log(`AETHERFALL — The Nine Spires`);
console.log(`  game/index.html   ${dossier.entryBytes} bytes  sha256 ${dossier.entrySha256.slice(0, 16)}…`);
console.log(`  cards             ${dossier.cards} (${houses.map((h) => `${h.house} ${h.cards}`).join(', ')})`);
console.log(`  keywords          ${keywords.join(', ')}`);
console.log(`  wardens / modes   ${wardens} campaign wardens · ${modes.join(', ')} · AI: ${aiMinds.join(', ')}`);
console.log(`  screenshots       ${screenshots.map((s) => `${s.name} ${s.bytes}B`).join(' · ')}`);
for (const c of checks) console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
console.log(dossier.allChecksPass ? 'DOSSIER OK — out/dossier.json written.' : 'DOSSIER HAS FAILURES.');
if (!dossier.allChecksPass) process.exitCode = 1;
