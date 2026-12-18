// Render Substack newsletter posts into the served HTML.
//
// The post list lives in data/substack.json. This script adds posts to it and
// rewrites the blocks between <!-- substack:start --> and <!-- substack:end -->
// in writing-v2.html (every post, as archive entries) and index.html (the newest
// three). Content ships in the markup, so the CSP stays 'self'.
//
// Substack answers 403 to GitHub's servers, so this script never fetches the
// feed itself. A Zapier "RSS new item" Zap sends each new post to the
// substack-sync workflow, which passes it here in SUBSTACK_POST.
//
// Usage:
//   SUBSTACK_POST='{"title":"…","link":"…","date":"…"}' node scripts/sync-substack.mjs
//   node scripts/sync-substack.mjs feed.xml     (merge a saved RSS or archive JSON file)
//   node scripts/sync-substack.mjs              (re-render from data/substack.json)
import fs from "node:fs";

const PUB = "https://civilizationalunity.substack.com";
const DATA = "data/substack.json";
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
const norm = (s) => decode(s).toLowerCase().replace(/[\u2018\u2019\u201c\u201d'"]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : "";
}

function parseFile(text) {
  if (/^[[{]/.test(text.trimStart())) {
    const data = JSON.parse(text);
    return (Array.isArray(data) ? data : data.posts || []).map((p) => ({ title: p.title || "", link: p.canonical_url || p.link || "", date: p.post_date || p.date }));
  }
  return [...text.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({
    title: tag(m[1], "title"),
    link: tag(m[1], "link"),
    date: tag(m[1], "pubDate"),
  }));
}

// Accept only well-formed posts on this publication; reject everything else.
function valid(p) {
  const title = decode(String(p.title || "")).replace(/\s+/g, " ").trim();
  const link = String(p.link || "").split("?")[0].split("#")[0].trim();
  const date = new Date(p.date || Date.now());
  if (!title || title.length > 300) return null;
  if (!/^https:\/\/civilizationalunity\.substack\.com\/p\/[a-z0-9-]+$/.test(link)) return null;
  if (Number.isNaN(date.getTime())) return null;
  return { title, link, date: date.toISOString() };
}

function splice(file, html, block) {
  const a = html.indexOf(START);
  const b = html.indexOf(END);
  if (a < 0 || b < a) throw new Error(`${file}: substack markers missing`);
  return html.slice(0, a + START.length) + block + html.slice(b);
}

const monthYear = (iso) => {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

// Load the stored list, then merge whatever this run was given.
const store = fs.existsSync(DATA) ? JSON.parse(fs.readFileSync(DATA, "utf8")) : { posts: [] };
let incoming = [];
if (process.env.SUBSTACK_POST) incoming = [JSON.parse(process.env.SUBSTACK_POST)];
else if (process.argv[2]) incoming = parseFile(fs.readFileSync(process.argv[2], "utf8"));

const accepted = incoming.map(valid).filter(Boolean);
if (incoming.length && !accepted.length) {
  console.error("No valid post in the input (needs a title, a civilizationalunity.substack.com/p/ link and a date); nothing changed.");
  process.exit(1);
}
const byLink = new Map(store.posts.map((p) => [p.link, p]));
for (const p of accepted) byLink.set(p.link, p); // a resend updates title or date
const posts = [...byLink.values()].sort((a, b) => b.date.localeCompare(a.date));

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
        `\n    <article class="piece" data-kind="essay"><div class="piece__meta"><span class="tag tag--essay">Newsletter</span><span class="piece__yr">${new Date(p.date).getUTCFullYear()}</span></div><div><h2 class="piece__t"><a href="${esc(p.link)}">${esc(p.title)}</a></h2><p class="piece__src">Substack newsletter, ${monthYear(p.date)}</p></div></article>`
    )
    .join("") + "\n    ";

const homeFile = "index.html";
const home = fs.readFileSync(homeFile, "utf8");
const homeBlock = posts.length
  ? `\n    <ul class="newsletter-latest" aria-label="Latest newsletter posts">` +
    posts
      .slice(0, HOME_COUNT)
      .map((p) => `\n      <li><a href="${esc(p.link)}">${esc(p.title)}</a> <span class="piece__yr">${monthYear(p.date)}</span></li>`)
      .join("") +
    `\n    </ul>\n    `
  : "\n    ";

let changed = 0;
const storeText = JSON.stringify({ publication: PUB, posts }, null, 2) + "\n";
for (const [file, before, after] of [
  [DATA, fs.existsSync(DATA) ? fs.readFileSync(DATA, "utf8") : "", storeText],
  [writingFile, writing, splice(writingFile, writing, archiveBlock)],
  [homeFile, home, splice(homeFile, home, homeBlock)],
]) {
  if (after !== before) {
    fs.writeFileSync(file, after);
    changed++;
  }
}
console.log(`${posts.length} posts stored; ${archive.length} in the archive (${posts.length - archive.length} listed elsewhere); ${changed} file(s) changed.`);
