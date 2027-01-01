#!/usr/bin/env node
/**
 * Copies new rescues from the current year's page into public/rescue-data.json.
 * Runs daily on GitHub (.github/workflows/sync.yml). No API key or packages needed.
 *
 *   node scripts/sync-rescues.mjs                 sync
 *   node scripts/sync-rescues.mjs --compare URL   compare a page with the data, write nothing
 *
 * If anything looks wrong, nothing is written and the run fails, so GitHub sends an email.
 * To correct an entry without editing the page, add it to data-fixes.json:
 *   { "434": { "species": "Rat Snake" } }
 * To accept a species not seen before, fix any one entry that uses it (even with the same name).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { normalizeSpecies, isVenomousName } from "../src/species.js";

const YEAR = 2027;
// If the year runs to a second page, add it here.
const PAGES = ["https://shiftingradius.com/sr27/"];

const DATA = new URL("../public/rescue-data.json", import.meta.url);
const FIXES = new URL("../data-fixes.json", import.meta.url);
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…" };
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&(\w+);/g, (all, n) => ENTITIES[n] ?? all);
const text = (html) => decode(html.replace(/<[^>]+>/g, "")).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
const all = (re, s) => [...s.matchAll(re)].map((m) => m[1]);

function parseDate(s) {
  const m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{2}|\d{4})$/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase());
  const year = Number(m[3]) % 100 + 2000;
  const day = Number(m[1]);
  return month >= 0 && new Date(year, month, day).getDate() === day ? { year } : null;
}

// The page lays each rescue out as one row: text on one side, photo on the other.
export function parsePage(html) {
  const entries = [];
  const body = html.split(/<footer|id="footer-outer"/)[0]; // keep the site footer out of the last entry
  for (const row of body.split(/id="fws_/)) {
    const heading = all(/<h3[^>]*>([\s\S]*?)<\/h3>/g, row).map(text).find((h) => /^\d+\s*\./.test(h));
    if (!heading) continue;
    const [, number, species] = heading.match(/^(\d+)\s*\.\s*(.*)$/);
    const small = all(/<h6[^>]*>([\s\S]*?)<\/h6>/g, row).map(text).filter(Boolean);
    const date = small.find(parseDate) ?? "";
    const images = all(/<img[^>]*?\ssrc="([^"]+\/wp-content\/uploads\/[^"]+)"/g, row)
      .map((u) => decode(u).replace(/^https:\/\/i\d\.wp\.com\//, "https://").split("?")[0]);
    const video = row.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
    entries.push({
      number: Number(number),
      species: species.trim(),
      description: all(/<p[^>]*>([\s\S]*?)<\/p>/g, row).map(text).filter(Boolean).join(" "),
      date,
      location: small.filter((s) => s !== date).join(", "),
      images: [...new Set(images)],
      youtubeId: video?.[1] ?? null,
    });
  }
  return entries;
}

async function fetchPage(url) {
  const res = await fetch(url, { headers: { "User-Agent": "rescue-dash-sync" } });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  const html = await res.text();
  const entries = parsePage(html);
  const headings = all(/<h3[^>]*>([\s\S]*?)<\/h3>/g, html).map(text).filter((h) => /^\d+\s*\./.test(h));
  if (entries.length !== headings.length) throw new Error(`${url}: found ${headings.length} numbered headings but read ${entries.length} entries. Has the page layout changed?`);
  return entries;
}

const data = JSON.parse(readFileSync(DATA, "utf8"));

if (process.argv[2] === "--compare") {
  const entries = await fetchPage(process.argv[3]);
  const known = new Map(data.rescues.map((r) => [r.number, r]));
  const differences = {};
  for (const e of entries) {
    for (const key of ["species", "description", "date", "location", "images", "youtubeId"]) {
      if (JSON.stringify(e[key]) !== JSON.stringify(known.get(e.number)?.[key])) (differences[key] ??= []).push([e.number, known.get(e.number)?.[key], e[key]]);
    }
  }
  console.log(`${entries.length} entries read`);
  for (const [key, list] of Object.entries(differences)) {
    console.log(`\n${key}: ${list.length} differ`);
    for (const [n, was, now] of list.slice(0, 6)) console.log(`  #${n}\n    data: ${JSON.stringify(was)}\n    page: ${JSON.stringify(now)}`);
  }
  process.exit(0);
}

const fixes = JSON.parse(readFileSync(FIXES, "utf8"));
const earlier = data.rescues.filter((r) => r.year < YEAR);
const current = data.rescues.filter((r) => r.year === YEAR);
const first = Math.max(...earlier.map((r) => r.number)) + 1;

const found = (await Promise.all(PAGES.map(fetchPage))).flat()
  .map((e) => ({ ...e, ...fixes[e.number] }))
  .sort((a, b) => a.number - b.number);

const knownSpecies = new Set([...data.rescues, ...Object.values(fixes)].filter((r) => r.species).map((r) => normalizeSpecies(r.species)));
const problems = [];
found.forEach((e, i) => {
  if (e.number !== first + i) problems.push(`Expected rescue #${first + i} but found #${e.number} (repeated or skipped number)`);
  if (parseDate(e.date)?.year !== YEAR) problems.push(`#${e.number}: date is missing, unreadable or not in ${YEAR}`);
  if (!e.location) problems.push(`#${e.number}: place is missing`);
  if (!knownSpecies.has(normalizeSpecies(e.species))) problems.push(`#${e.number}: species "${e.species}" has not been seen before`);
});
if (found.length < current.length) problems.push(`The page has ${found.length} entries but the dashboard already has ${current.length} for ${YEAR}`);

if (problems.length) {
  console.error(`Nothing was updated:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}

const updated = found.map((e) => ({ ...e, venomous: e.venomous ?? isVenomousName(e.species), year: YEAR }));
if (JSON.stringify(updated) === JSON.stringify(current)) {
  console.log(`No change: ${current.length} rescues for ${YEAR}.`);
  process.exit(0);
}

const rescues = [...earlier, ...updated];
const venomous = rescues.filter((r) => r.venomous).length;
data.meta = {
  total: rescues.length,
  venomous,
  nonVenomous: rescues.length - venomous,
  withVideo: rescues.filter((r) => r.youtubeId).length,
  lastUpdated: new Date().toISOString(),
  latestRescue: Math.max(...rescues.map((r) => r.number)),
};
data.rescues = rescues;
writeFileSync(DATA, JSON.stringify(data, null, 2));
console.log(`Updated: ${updated.length} rescues for ${YEAR}, ${rescues.length} in all.`);
