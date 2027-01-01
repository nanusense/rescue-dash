import { useState, useEffect, useMemo, useRef } from "react";
import "./styles.css";
import { normalizeSpecies, isVenomousName } from "./species.js";

// ── CONFIG ────────────────────────────────────────────────────────────────────
const DATA_URL = "./rescue-data.json";
// The running year shows as "so far", and is averaged over the months gone by.
const TODAY = new Date();
const CURRENT_YEAR = TODAY.getFullYear();
const monthsIn = (y) => (y === CURRENT_YEAR ? TODAY.getMonth() + 1 : 12);

const isVenomous = (r) => r.venomous ?? isVenomousName(r.species);

// ── DATE PARSING ──────────────────────────────────────────────────────────────
const MONTH_NAMES = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTH_IDX = Object.fromEntries(MONTH_NAMES.map((m, i) => [m.toLowerCase(), i]));

function parseRescueDate(dateStr) {
  if (!dateStr) return null;
  const m = dateStr.match(/(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{2,4})/); // also reads "Sept"
  if (!m) return null;
  const month = MONTH_IDX[m[2].toLowerCase()];
  if (month === undefined) return null;
  let year = parseInt(m[3]);
  if (year < 100) year += 2000;
  return { day: parseInt(m[1]), month, year, ts: new Date(year, month, parseInt(m[1])).getTime() };
}

// ── SPECIES NORMALISATION ─────────────────────────────────────────────────────
// ── HELPERS ───────────────────────────────────────────────────────────────────
const tally = (list, key) => {
  const out = {};
  for (const item of list) {
    const k = key(item);
    if (k !== null && k !== undefined && k !== "") out[k] = (out[k] || 0) + 1;
  }
  return out;
};
const ranked = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1]);
const count = (n) => `${n} ${n === 1 ? "rescue" : "rescues"}`;
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);
const speciesOf = (r) => normalizeSpecies(r.species);
const monthOf = (r) => parseRescueDate(r.date)?.month;

// WordPress's image CDN serves a resized copy; the original is the fallback.
const sized = (url, w) =>
  url.startsWith("https://shiftingradius.com/wp-content/")
    ? `${url.replace("https://", "https://i0.wp.com/")}?w=${w}`
    : url;

function Photo({ url, width, alt }) {
  if (!url) return null;
  return (
    <img
      src={sized(url, width)} alt={alt} loading="lazy"
      onError={(e) => {
        if (e.target.src !== url) e.target.src = url;
        else e.target.hidden = true;
      }}
    />
  );
}

const NO_FILTERS = { year: null, month: null, species: "", kind: "all", location: "", search: "" };
const PAGE_SIZE = 36;

// ── HEAT TABLE (species by year, species by month) ────────────────────────────
function HeatTable({ caption, rows, columns, value, onCell, totals, tone }) {
  const max = Math.max(...rows.flatMap((r) => columns.map((c) => value(r, c.id))), 1);
  return (
    <div className="scroller" tabIndex={0} role="region" aria-label={caption}>
      <table className="heat">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Species</th>
            {columns.map((c) => <th scope="col" key={c.id}>{c.label}</th>)}
            {totals && <th scope="col">All</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row} className={tone?.(row)}>
              <th scope="row">{row}</th>
              {columns.map((c) => {
                const n = value(row, c.id);
                const share = n ? 12 + (n / max) * 88 : 0;
                return (
                  <td key={c.id}>
                    {n ? (
                      <button className={share > 55 ? "is-deep" : ""} style={{ "--heat": `${share}%` }}
                        onClick={() => onCell(row, c.id)} aria-label={`${row}, ${c.label}: ${n}`}>{n}</button>
                    ) : <span className="heat-none"><span aria-hidden="true">·</span><b>0</b></span>}
                  </td>
                );
              })}
              {totals && <td className="heat-total">{totals[row]}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── DASHBOARD ─────────────────────────────────────────────────────────────────
function Panel({ title, note, wide, children }) {
  return (
    <section className={`panel ${wide || ""}`}>
      <header><h2>{title}</h2>{note && <p>{note}</p>}</header>
      {children}
    </section>
  );
}

function Key() {
  return <p className="key"><span><i className="venom" />Venomous</span><span><i className="safe" />Non-venomous</span></p>;
}

function Columns({ items, onPick }) {
  const max = Math.max(...items.map((i) => i.venom + i.safe), 1);
  return (
    <div className="columns">
      {items.map((i) => (
        <button key={i.label} className={`column ${i.dim ? "dim" : ""}`} onClick={() => onPick(i)} aria-label={`${i.label}: ${i.venom + i.safe} rescues, ${i.venom} venomous`}>
          <b>{i.venom + i.safe}</b>
          <span className="column-track">
            <span className="column-bar" style={{ flexBasis: `${((i.venom + i.safe) / max) * 100}%` }}>
              <i className="venom" style={{ flexGrow: i.venom }} />
              <i className="safe" style={{ flexGrow: i.safe }} />
            </span>
          </span>
          <small>{i.label}</small>
        </button>
      ))}
    </div>
  );
}

// Each column is headed by its year and total; the two lines show the split.
function YearTrend({ items, selected, onPick }) {
  const max = Math.max(...items.flatMap((i) => [i.venom, i.safe]), 1);
  const x = (n) => ((n + 0.5) / items.length) * 100;
  const drop = (count) => 1 - count / max;
  // the running year is joined by a dashed line, so a part year does not read as a fall
  const solid = items[items.length - 1]?.y === CURRENT_YEAR ? items.length - 1 : items.length;
  const line = (key, from, to) => items.slice(from, to).map((item, n) => `${x(from + n)},${drop(item[key]) * 100}`).join(" ");
  return (
    <div className="trend">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {["venom", "safe"].map((key) => (
          <g key={key}>
            <polyline className={key} points={line(key, 0, solid)} vectorEffect="non-scaling-stroke" />
            {solid < items.length && <polyline className={`${key} partial`} points={line(key, solid - 1)} vectorEffect="non-scaling-stroke" />}
          </g>
        ))}
      </svg>
      {items.map((item, n) => (
        <button key={item.y} className={selected !== null && selected !== item.y ? "dim" : ""} aria-pressed={selected === item.y}
          style={{ left: `${x(n) - 50 / items.length}%`, width: `${100 / items.length}%` }} onClick={() => onPick(item.y)}
          aria-label={`${item.y}: ${item.venom + item.safe} rescues, ${item.venom} venomous, ${item.safe} non-venomous`}>
          <span>{item.y}</span>
          <b>{item.venom + item.safe}</b>
          {["venom", "safe"].map((key) => {
            // the higher count is labelled above its point, the lower one below, so they never collide
            const above = key === "venom" ? item.venom >= item.safe : item.safe > item.venom;
            return (
              <span key={key} className={`point ${key} ${above ? "above" : "below"}`} style={{ "--drop": drop(item[key]) }}>
                <em>{item[key]}</em>
              </span>
            );
          })}
        </button>
      ))}
    </div>
  );
}

function Donut({ venom, safe }) {
  const share = pct(venom, venom + safe);
  return (
    <div className="donut-row">
      <div className="donut" role="img" aria-label={`${share}% venomous`} style={{ "--share": `${share}%` }}>
        <span><b>{share}%</b>venomous</span>
      </div>
      <dl>
        <div><dt><i className="venom" />Venomous</dt><dd>{venom}</dd></div>
        <div><dt><i className="safe" />Non-venomous</dt><dd>{safe}</dd></div>
      </dl>
    </div>
  );
}

// Wedge area, not length, is proportional to the count.
function SeasonWheel({ items, onPick }) {
  const max = Math.max(...items.map((i) => i.venom + i.safe), 1);
  const R = 116;
  const at = (r, deg) => `${(r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(-r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  const wedge = (r, i) => `M0 0 L${at(r, i * 30 - 14)} A${r} ${r} 0 0 1 ${at(r, i * 30 + 14)} Z`;
  return (
    <svg className="wheel" viewBox="-160 -160 320 320" role="group" aria-label="Rescues by month, as a wheel">
      {[0.25, 0.5, 1].map((f) => <circle key={f} r={R * Math.sqrt(f)} />)}
      {items.map((item, i) => {
        const total = item.venom + item.safe;
        const [x, y] = at(R + 24, i * 30).split(" ").map(Number);
        return (
          <g key={item.label} role="button" tabIndex={0} aria-label={`${item.label}: ${total} rescues, ${item.venom} venomous`}
            onClick={() => onPick(item)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(item); } }}>
            <path className="hit" d={wedge(R, i)} />
            <path className="safe" d={wedge(R * Math.sqrt(total / max), i)} />
            <path className="venom" d={wedge(R * Math.sqrt(item.venom / max), i)} />
            <text x={x} y={y - 3}>{item.label}</text>
            <text className="count" x={x} y={y + 11}>{total}</text>
          </g>
        );
      })}
    </svg>
  );
}

const MONTH_FULL = ["January","February","March","April","May","June","July","August","September","October","November","December"];

// Chart titles state the finding, worked out from whatever is on screen.
function yearTitle(items) {
  const max = Math.max(...items.map((i) => i.total));
  const top = items.filter((i) => i.total === max).map((i) => i.y);
  if (top.length === 1 && top[0] === CURRENT_YEAR) return `${top[0]} is the busiest year so far, with ${max}`;
  return top.length === 1 ? `${top[0]} was the busiest year, with ${max}` : `${top.join(" and ")} were the busiest years, with ${max} each`;
}

function venomTitle(venom, total) {
  const share = venom / (total || 1);
  if (share === 0.5) return "Half were venomous";
  if (share > 0.5 && share <= 0.55) return "Just over half were venomous";
  if (share >= 0.45 && share < 0.5) return "Just under half were venomous";
  return `${pct(venom, total)}% were venomous`;
}

function monthTitle(months, year) {
  const oneYear = year !== null;
  const totals = months.map((m) => m.venom + m.safe);
  const max = Math.max(...totals);
  const top = MONTH_FULL.filter((_, i) => totals[i] === max);
  if (year === CURRENT_YEAR && top.length === 1) return `${top[0]} is the busiest month so far, with ${max}`;
  if (top.length === 1) return `${top[0]} ${oneYear ? "was" : "is"} the busiest month, with ${max}`;
  if (top.length === 2) return `${top.join(" and ")} ${oneYear ? "were" : "are"} the busiest months, with ${max} each`;
  return "Rescues by month";
}

// "by far" only when the leader has at least one and a half times the runner-up
function speciesTitle(species) {
  const [first, second] = species;
  if (!first) return "Species";
  if (second && second[1] === first[1]) return `${first[0]} and ${second[0]} lead`;
  return `${first[0]} leads${!second || first[1] >= second[1] * 1.5 ? " by far" : ""}`;
}

const split = (list) => {
  const venom = list.filter(isVenomous).length;
  return { venom, safe: list.length - venom };
};

function Overview({ rescues, years, onBrowse, onOpen }) {
  const [year, setYear] = useState(null);
  const list = useMemo(() => (year ? rescues.filter((r) => r.year === year) : rescues), [rescues, year]);
  const before = year ? rescues.filter((r) => r.year === year - 1) : [];
  const pick = (patch) => onBrowse({ year, ...patch });

  const totals = tally(list, speciesOf);
  const species = ranked(totals);
  const venomousNames = new Set(list.filter(isVenomous).map(speciesOf));
  const { venom, safe } = split(list);
  const months = MONTH_NAMES.map((label, month) => ({ label, month, ...split(list.filter((r) => monthOf(r) === month)) }));

  const dated = list.map((r) => ({ r, p: parseRescueDate(r.date) })).filter((x) => x.p).sort((a, b) => a.p.ts - b.p.ts);
  const busiest = ranked(tally(dated, (x) => `${MONTH_NAMES[x.p.month]} ${x.p.year}`))[0];
  let gap = { days: 0, label: "" };
  for (let i = 1; i < dated.length; i++) {
    const days = Math.round((dated[i].p.ts - dated[i - 1].p.ts) / 86400000);
    if (days > gap.days) gap = { days, label: `${dated[i - 1].r.date} to ${dated[i].r.date}` };
  }

  const tied = species.filter(([, n]) => n === species[0]?.[1]).length;
  const change = before.length ? list.length - before.length : null;
  const kpis = [
    ["Rescues", list.length, year === CURRENT_YEAR ? `So far in ${year}` : change === null ? `About ${Math.round(list.length / (year ? 12 : years.reduce((n, y) => n + monthsIn(y), 0)))} a month` : (change === 0 ? `Same as in ${year - 1}` : `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than in ${year - 1}`)],
    ["Species", species.length, `${species.filter(([, n]) => n === 1).length} seen only once`],
    ["Most rescued", tied > 1 ? `${tied}-way tie` : species[0]?.[0] ?? "-", tied > 1 ? `${count(species[0][1])} each` : `${count(species[0]?.[1] ?? 0)}, ${pct(species[0]?.[1] ?? 0, list.length)}% of all`],
    ["Busiest month", busiest?.[0] ?? "-", count(busiest?.[1] ?? 0)],
    ["Longest gap between rescues", gap.days ? `${gap.days} days` : "-", gap.label],
  ];

  const table = years.map((y) => {
    const l = rescues.filter((r) => r.year === y);
    return { y, total: l.length, perMonth: Math.round(l.length / monthsIn(y)), venom: pct(l.filter(isVenomous).length, l.length), video: l.filter((r) => r.youtubeId).length };
  });

  const yearTotals = years.map((y) => ({ y, ...split(rescues.filter((r) => r.year === y)) }));

  return (
    <div className="dash container">
      <div className="toolbar">
        <div>
          <h1>Snake rescues by Sandeep Nanu</h1>
          <p>My own rescues and active assists in and around Goodearth Malhar and Kengeri, Bangalore.{" "}
            <button type="button" className="info" popovertarget="about-data" aria-label="About these numbers">
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <circle cx="10" cy="10" r="10" />
                <path d="M10 9v5.5M10 5.6v.2" />
              </svg>
            </button>
          </p>
          <div id="about-data" className="about" popover="auto">
            <h2>About these numbers</h2>
            <p>This is only my data, and other rescuers work here too. I also get many calls that aren't recorded: I list a call only when I step in. A non-venomous snake left alone after I've reassured the resident, or one that's gone before I arrive, isn't counted. So don't read these numbers as the total of snake sightings or calls.</p>
            <button type="button" className="btn" popovertarget="about-data" popovertargetaction="hide">Close</button>
          </div>
        </div>
        <div className="segmented" role="group" aria-label="Year">
          {[null, ...years].map((y) => (
            <button key={y ?? "all"} aria-pressed={year === y} onClick={() => setYear(y)}>{y ?? "All"}</button>
          ))}
        </div>
      </div>

      <dl className="kpis">
        {kpis.map(([label, value, sub]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd><dd className="sub">{sub}</dd></div>
        ))}
      </dl>

      <Panel title={yearTitle(yearTotals.map((i) => ({ y: i.y, total: i.venom + i.safe })))} note={year ? `${year} selected` : `${rescues.length} in all${years.includes(CURRENT_YEAR) ? `, ${CURRENT_YEAR} so far` : ""}`} wide="span-8 tone-blue">
        <YearTrend items={yearTotals}
          selected={year} onPick={(y) => setYear(year === y ? null : y)} />
        <Key />
      </Panel>
      <Panel title={venomTitle(venom, venom + safe)} wide="span-4 tone-violet">
        <Donut venom={venom} safe={safe} />
      </Panel>

      <Panel title={monthTitle(months, year)} wide="span-8 tone-sky">
        <Columns items={months} onPick={(i) => pick({ month: i.month })} />
        <Key />
      </Panel>
      <Panel title="The year in a circle" wide="span-4 tone-amber">
        <SeasonWheel items={months} onPick={(i) => pick({ month: i.month })} />
        <Key />
      </Panel>

      <div className="span-5 list-column">
        <Panel title={speciesTitle(species)} note={`${species.length} recorded`} wide="tone-pink">
          <ol className="list shares">
            {species.map(([name, count]) => (
              <li key={name}>
                <button onClick={() => pick({ species: name })}>
                  <span>{name}</span>
                  <span className="meter"><i className={venomousNames.has(name) ? "venom" : "safe"} style={{ width: `${(count / species[0][1]) * 100}%` }} /></span>
                  <b>{count}</b>
                <small>{pct(count, list.length) || "<1"}%</small>
                </button>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
      <Panel title="When each species turns up" note="Darker is more" wide="span-7 tone-violet">
        <HeatTable caption="Rescues by species and month" rows={species.map(([n]) => n)}
          columns={MONTH_NAMES.map((label, id) => ({ id, label }))}
          value={(sp, m) => list.filter((r) => speciesOf(r) === sp && monthOf(r) === m).length}
          onCell={(sp, m) => pick({ species: sp, month: m })}
          tone={(sp) => (venomousNames.has(sp) ? "tone-venom" : "tone-safe")} />
        <Key />
      </Panel>

      <Panel title="Species by year" wide="span-12 tone-amber">
        <HeatTable caption="Rescues by species and year" rows={ranked(tally(rescues, speciesOf)).map(([n]) => n)} totals={tally(rescues, speciesOf)}
          columns={years.map((y) => ({ id: y, label: String(y) }))}
          value={(sp, y) => rescues.filter((r) => speciesOf(r) === sp && r.year === y).length}
          onCell={(sp, y) => onBrowse({ species: sp, year: y })}
          tone={(sp) => (rescues.some((r) => isVenomous(r) && speciesOf(r) === sp) ? "tone-venom" : "tone-safe")} />
        <Key />
      </Panel>
        <Panel title="Year over year" wide="span-12 tone-sky">
        <div className="scroller">
          <table className="ledger">
            <thead><tr><th scope="col">Year</th><th scope="col">Rescues</th><th scope="col">Per month</th><th scope="col">Venomous</th><th scope="col">Video</th></tr></thead>
            <tbody>
              {table.map((r) => (
                <tr key={r.y} className={year === r.y ? "current" : ""}>
                  <th scope="row"><button onClick={() => setYear(r.y)}>{r.y}</button>{r.y === CURRENT_YEAR && <small> so far</small>}</th>
                  <td>{r.total}</td><td>{r.perMonth}</td><td>{r.venom}%</td><td>{r.video}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Latest rescues" wide="span-12 tone-blue">
        <ul className="recent">
          {list.slice(-6).reverse().map((r) => (
            <li key={r.number}>
              <button onClick={() => onOpen(r, list)}>
                <span className="thumb"><Photo url={r.images?.[0]} width={500} alt="" /></span>
                <span>{speciesOf(r)}</span>
                <small>{r.date}, {r.location}</small>
              </button>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

// ── BROWSE ────────────────────────────────────────────────────────────────────
function Browse({ rescues, years, filters, setFilters, onOpen }) {
  const [shown, setShown] = useState(PAGE_SIZE);
  useEffect(() => setShown(PAGE_SIZE), [filters]);
  const set = (patch) => setFilters((f) => ({ ...f, ...patch }));

  const list = rescues.filter((r) =>
    (!filters.year || r.year === filters.year) &&
    (filters.month === null || monthOf(r) === filters.month) &&
    (!filters.species || speciesOf(r) === filters.species) &&
    (filters.kind !== "venomous" || isVenomous(r)) &&
    (filters.kind !== "nonvenomous" || !isVenomous(r)) &&
    (filters.kind !== "video" || r.youtubeId) &&
    (!filters.location || r.location?.trim() === filters.location) &&
    (!filters.search || speciesOf(r).toLowerCase().includes(filters.search.toLowerCase()))
  );
  const allSpecies = [...new Set(rescues.map(speciesOf))].sort();
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  return (
    <div className="page container">
      <h1>{list.length} {list.length === 1 ? "rescue" : "rescues"}</h1>
      <div className="filters">
        <label>Search species<input type="search" value={filters.search} onChange={(e) => set({ search: e.target.value })} /></label>
        <label>Species
          <select value={filters.species} onChange={(e) => set({ species: e.target.value })}>
            <option value="">All species</option>
            {allSpecies.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>Year
          <select value={filters.year ?? ""} onChange={(e) => set({ year: e.target.value ? Number(e.target.value) : null })}>
            <option value="">All years</option>
            {years.map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
        <label>Month
          <select value={filters.month ?? ""} onChange={(e) => set({ month: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">All months</option>
            {MONTH_NAMES.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
        </label>
        <label>Show
          <select value={filters.kind} onChange={(e) => set({ kind: e.target.value })}>
            <option value="all">Everything</option>
            <option value="venomous">Venomous</option>
            <option value="nonvenomous">Non-venomous</option>
            <option value="video">With video</option>
          </select>
        </label>
      </div>
      {filtered && (
        <div className="applied">
          {filters.location && <span>Found at {filters.location}</span>}
          <button className="link" onClick={() => setFilters(NO_FILTERS)}>Clear all filters</button>
        </div>
      )}
      {list.length === 0 && <p className="standfirst">No rescue matches these filters.</p>}
      <ul className="gallery">
        {list.slice(0, shown).map((r) => (
          <li key={r.number}>
            <button onClick={() => onOpen(r, list)}>
              <span className="gallery-photo"><Photo url={r.images?.[0]} width={800} alt="" /></span>
              <span className="gallery-title">{speciesOf(r)}</span>
              <span className="gallery-meta">
                <span>No. {r.number}, {r.date}</span>
                <span>{r.location}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {shown < list.length && (
        <button className="btn" onClick={() => setShown((n) => n + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, list.length - shown)} more</button>
      )}
    </div>
  );
}

// ── FIND BY NUMBER ────────────────────────────────────────────────────────────
function Lookup({ rescues, latest, onOpen }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const find = (num) => {
    const n = parseInt(num, 10);
    if (isNaN(n) || n < 1 || n > latest) return setError(`Enter a number from 1 to ${latest}.`);
    const found = rescues.find((r) => r.number === n);
    if (!found) return setError(`Rescue ${n} is not in the archive.`);
    setError("");
    onOpen(found, rescues);
  };
  return (
    <div className="page container">
      <h1>Find a rescue</h1>
      <form className="lookup" onSubmit={(e) => { e.preventDefault(); find(value); }} noValidate>
        <label htmlFor="lookup-number">Rescue number, 1 to {latest}</label>
        <div className="lookup-row">
          <input id="lookup-number" type="number" min={1} max={latest} value={value}
            aria-invalid={Boolean(error)} onChange={(e) => setValue(e.target.value)} />
          <button className="btn btn-primary" type="submit">Find rescue</button>
        </div>
        <p className="error" role="alert">{error}</p>
      </form>
      <h2 className="minor">Milestones</h2>
      <div className="milestones">
        {[1, 6, 50, 100, 150, 200, 250, 300, 350, 400, latest].map((n) => (
          <button key={n} className="btn" onClick={() => { setValue(String(n)); find(n); }}>{n}</button>
        ))}
      </div>
    </div>
  );
}

// ── DETAIL ────────────────────────────────────────────────────────────────────
function Detail({ rescue, list, onChange, onClose }) {
  const ref = useRef(null);
  const i = list.findIndex((r) => r.number === rescue.number);
  const prev = list[i - 1];
  const next = list[i + 1];

  useEffect(() => { if (!ref.current.open) ref.current.showModal(); }, []);
  useEffect(() => { ref.current.scrollTop = 0; }, [rescue.number]);

  return (
    <dialog ref={ref} className="detail" aria-label={`Rescue ${rescue.number}`} onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && next) onChange(next);
        if (e.key === "ArrowLeft" && prev) onChange(prev);
      }}>
      <div className="detail-bar">
        <button className="btn" disabled={!prev} onClick={() => onChange(prev)}>Previous</button>
        <button className="btn" disabled={!next} onClick={() => onChange(next)}>Next</button>
        <button className="btn btn-primary" onClick={() => ref.current.close()}>Close</button>
      </div>
      <article key={rescue.number}>
        <div className="detail-head">
          <h2>{speciesOf(rescue)}</h2>
          <dl>
            <div><dt>Rescue</dt><dd>{rescue.number}</dd></div>
            <div><dt>Date</dt><dd>{rescue.date}</dd></div>
            <div><dt>Place</dt><dd>{rescue.location}</dd></div>
            <div><dt>Venom</dt><dd>{isVenomous(rescue) ? "Venomous" : "Non-venomous"}</dd></div>
          </dl>
        </div>
        {rescue.description && <p className="standfirst">{rescue.description}</p>}
        {rescue.images?.slice(0, 2).map((url) => (
          <Photo key={url} url={url} width={1600} alt={`${speciesOf(rescue)}, rescue ${rescue.number}`} />
        ))}
        {rescue.youtubeId && (
          <iframe className="video" src={`https://www.youtube.com/embed/${rescue.youtubeId}`} title="Rescue video"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
        )}
      </article>
    </dialog>
  );
}

function ThemeIcon({ dark }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {dark ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
      ) : (
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      )}
    </svg>
  );
}

// ── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("overview");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [open, setOpen] = useState(null);
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem("theme-choice") === "dark"; } catch { return false; }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try { localStorage.setItem("theme-choice", dark ? "dark" : "light"); } catch {}
  }, [dark]);

  useEffect(() => {
    fetch(DATA_URL)
      .then((r) => { if (!r.ok) throw new Error("Could not load rescue-data.json"); return r.json(); })
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  const rescues = useMemo(() => (data ? data.rescues.filter((r) => r.year <= CURRENT_YEAR) : []), [data]);
  const years = useMemo(() => [...new Set(rescues.map((r) => r.year))].sort(), [rescues]);
  const stats = useMemo(() => {
    const venomous = rescues.filter(isVenomous).length;
    return {
      total: rescues.length,
      venomous,
      venPct: pct(venomous, rescues.length),
      withVideo: rescues.filter((r) => r.youtubeId).length,
      latest: rescues.length ? Math.max(...rescues.map((r) => r.number)) : 0,
    };
  }, [rescues]);

  const go = (id) => { setView(id); window.scrollTo(0, 0); };
  const browse = (patch) => { setFilters({ ...NO_FILTERS, ...patch }); go("rescues"); };
  const openRescue = (rescue, list) => setOpen({ rescue, list });
  const random = () => openRescue(rescues[Math.floor(Math.random() * rescues.length)], rescues);

  if (error) return <div className="status container"><h1>The archive did not load</h1><p>{error}. Reload the page to try again.</p></div>;
  if (!data) return <div className="status container" role="status"><p>Loading the archive…</p></div>;

  return (
    <>
      <header className="masthead">
        <div className="masthead-inner container">
          <button className="wordmark" onClick={() => go("overview")}>Snake Rescue Archive</button>
          <nav aria-label="Sections">
            {[["overview", "Overview"], ["rescues", "Rescues"], ["find", "Find a number"]].map(([id, label]) => (
              <button key={id} aria-current={view === id ? "page" : undefined}
                onClick={() => (id === "rescues" ? browse({}) : go(id))}>{label}</button>
            ))}
            <button onClick={random}>Random</button>
          </nav>
          <button className="btn theme-toggle" onClick={() => setDark(!dark)}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
            <ThemeIcon dark={dark} />
          </button>
        </div>
      </header>

      <main>
        {view === "overview" && <Overview rescues={rescues} years={years} onBrowse={browse} onOpen={openRescue} />}
        {view === "rescues" && <Browse rescues={rescues} years={years} filters={filters} setFilters={setFilters} onOpen={openRescue} />}
        {view === "find" && <Lookup rescues={rescues} latest={stats.latest} onOpen={openRescue} />}
      </main>

      <footer className="colophon">
        <div className="container">
          <p>Full field notes on <a href="https://shiftingradius.com/snake-rescues" target="_blank" rel="noopener noreferrer">shiftingradius.com</a>.</p>
          <p>{years[0]} to {years[years.length - 1]}.{years.includes(CURRENT_YEAR) && ` ${CURRENT_YEAR} is still in progress.`}</p>
        </div>
      </footer>

      {open && (
        <Detail rescue={open.rescue} list={open.list}
          onChange={(rescue) => setOpen((o) => ({ ...o, rescue }))}
          onClose={() => setOpen(null)} />
      )}
    </>
  );
}
