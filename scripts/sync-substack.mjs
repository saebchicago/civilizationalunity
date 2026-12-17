// Pull posts from the Substack newsletter into the served HTML.
//
// Writes posts between <!-- substack:start --> and <!-- substack:end --> in
// writing-v2.html (the full list, as archive entries) and index.html (the
// newest three). Content ships in the markup: no client-side fetch, so the CSP
// stays 'self'. Pages change only when the feed changes.
//
// Usage: node scripts/sync-substack.mjs            (fetch live feed)
//        node scripts/sync-substack.mjs feed.xml   (read a saved RSS or archive JSON file)
import fs from "node:fs";

const PUB = "https://civilizationalunity.substack.com";
const HOME_COUNT = 3;
const START = "<!-- substack:start -->";
const END = "<!-- substack:end -->";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const decode = (s) =>
  s
    .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .trim();
const norm = (s) => s.toLowerCase().replace(/[\u2018\u2019\u201c\u201d'"]/g, "").replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, " ").trim();

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : "";
}

function parseRss(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({
    title: tag(m[1], "title"),
    link: tag(m[1], "link"),
    date: new Date(tag(m[1], "pubDate")),
  }));
}

function parseArchive(json) {
  const data = JSON.parse(json);
  return (Array.isArray(data) ? data : data.posts || []).map((p) => ({ title: p.title || "", link: p.canonical_url || "", date: new Date(p.post_date) }));
}

function parse(text) {
  return /^[[{]/.test(text.trimStart()) ? parseArchive(text) : parseRss(text);
}

async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": "civilizationalunity.com feed sync", Accept: "*/*" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

async function load() {
  if (process.argv[2]) return parse(fs.readFileSync(process.argv[2], "utf8"));
  try {
    return parseRss(await get(`${PUB}/feed`));
  } catch (e) {
    console.warn(`RSS failed (${e.message}); trying the archive API`);
    return parseArchive(await get(`${PUB}/api/v1/archive?sort=new&limit=25`));
  }
}

function clean(posts) {
  const seen = new Set();
  return posts
    .map((p) => ({ ...p, link: p.link.split("?")[0].split("#")[0] }))
    .filter((p) => p.title && p.link.startsWith(`${PUB}/p/`) && !Number.isNaN(p.date.getTime()))
    .filter((p) => !seen.has(p.link) && seen.add(p.link))
    .sort((a, b) => b.date - a.date);
}

function splice(file, html, block) {
  const a = html.indexOf(START);
  const b = html.indexOf(END);
  if (a < 0 || b < a) throw new Error(`${file}: substack markers missing`);
  return html.slice(0, a + START.length) + block + html.slice(b);
}

const monthYear = (d) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

const posts = clean(await load());
if (!posts.length) {
  console.error("Feed returned no posts; leaving pages unchanged.");
  process.exit(1);
}

// Writing page: skip posts the archive already lists under another venue (cross-posts).
const writingFile = "writing-v2.html";
const writing = fs.readFileSync(writingFile, "utf8");
const outside = writing.slice(0, writing.indexOf(START)) + writing.slice(writing.indexOf(END));
const listed = new Set([...outside.matchAll(/<h2 class="piece__t">(?:<a [^>]*>)?([\s\S]*?)(?:<\/a>)?<\/h2>/g)].map((m) => norm(m[1])));
const archive = posts.filter((p) => !listed.has(norm(p.title)));
const archiveBlock =
  archive
    .map(
      (p) =>
        `\n    <article class="piece" data-kind="essay"><div class="piece__meta"><span class="tag tag--essay">Newsletter</span><span class="piece__yr">${p.date.getUTCFullYear()}</span></div><div><h2 class="piece__t"><a href="${esc(p.link)}">${esc(p.title)}</a></h2><p class="piece__src">Substack newsletter, ${monthYear(p.date)}</p></div></article>`
    )
    .join("") + "\n    ";

const homeFile = "index.html";
const home = fs.readFileSync(homeFile, "utf8");
const homeBlock =
  `\n    <ul class="newsletter-latest" aria-label="Latest newsletter posts">` +
  posts
    .slice(0, HOME_COUNT)
    .map((p) => `\n      <li><a href="${esc(p.link)}">${esc(p.title)}</a> <span class="piece__yr">${monthYear(p.date)}</span></li>`)
    .join("") +
  `\n    </ul>\n    `;

let changed = 0;
for (const [file, before, after] of [
  [writingFile, writing, splice(writingFile, writing, archiveBlock)],
  [homeFile, home, splice(homeFile, home, homeBlock)],
]) {
  if (after !== before) {
    fs.writeFileSync(file, after);
    changed++;
  }
}
console.log(`${posts.length} posts in feed; ${archive.length} added to the archive (${posts.length - archive.length} already listed elsewhere); ${changed} page(s) changed.`);
