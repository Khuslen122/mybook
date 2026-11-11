import { unzipSync, strFromU8 } from "fflate";

/** Metadata + plain text extracted from an uploaded book file. */
export type ImportedBook = {
  title?: string;
  author?: string;
  /** book body as plain text, paragraphs separated by blank lines */
  text: string;
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? m;
  });
}

/** Turn an HTML/XHTML fragment into plain text with blank-line paragraph breaks. */
function htmlToText(html: string): string {
  const withoutHead = html
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "");

  const broken = withoutHead
    // block-level boundaries become paragraph breaks
    .replace(/<\/(p|div|h[1-6]|li|blockquote|section|article|tr)\s*>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    // drop every remaining tag
    .replace(/<[^>]+>/g, "");

  return decodeEntities(broken)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n\n")
    .map((block) => block.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

function firstMatch(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const m = re.exec(xml);
  return m ? decodeEntities(m[1].replace(/<[^>]+>/g, "")).trim() : undefined;
}

/** Resolve an href relative to the directory of the OPF file inside the zip. */
function resolvePath(opfPath: string, href: string): string {
  const base = opfPath.includes("/")
    ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1)
    : "";
  const parts = (base + decodeURIComponent(href)).split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (part === "." || part === "") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

function parseEpub(bytes: Uint8Array): ImportedBook {
  const files = unzipSync(bytes);
  const fileNames = Object.keys(files);

  // The container points at the OPF (package) file.
  const container = files["META-INF/container.xml"];
  let opfPath: string | undefined;
  if (container) {
    opfPath = /full-path="([^"]+)"/i.exec(strFromU8(container))?.[1];
  }
  opfPath ??= fileNames.find((f) => f.toLowerCase().endsWith(".opf"));
  if (!opfPath || !files[opfPath]) {
    throw new Error("This EPUB is missing its package file.");
  }

  const opf = strFromU8(files[opfPath]);
  const title = firstMatch(opf, "dc:title") ?? firstMatch(opf, "title");
  const author = firstMatch(opf, "dc:creator") ?? firstMatch(opf, "creator");

  // manifest: id -> href; spine: ordered list of idrefs to read.
  const manifest = new Map<string, string>();
  for (const m of opf.matchAll(/<item\b[^>]*>/gi)) {
    const tag = m[0];
    const id = /id="([^"]+)"/i.exec(tag)?.[1];
    const href = /href="([^"]+)"/i.exec(tag)?.[1];
    if (id && href) manifest.set(id, href);
  }

  const spine = [...opf.matchAll(/<itemref\b[^>]*>/gi)]
    .map((m) => /idref="([^"]+)"/i.exec(m[0])?.[1])
    .filter((id): id is string => Boolean(id));

  const hrefs = spine.length
    ? spine.map((id) => manifest.get(id)).filter((h): h is string => Boolean(h))
    : // no usable spine: fall back to every (x)html file in the archive
      fileNames.filter((f) => /\.x?html?$/i.test(f));

  const parts: string[] = [];
  for (const href of hrefs) {
    const full = spine.length ? resolvePath(opfPath, href) : href;
    const data = files[full];
    if (!data) continue;
    const text = htmlToText(strFromU8(data));
    if (text) parts.push(text);
  }

  const text = parts.join("\n\n");
  if (!text.trim()) throw new Error("No readable text found in this EPUB.");
  return { title, author, text };
}

// ---------------------------------------------------------------------------
// PDF: rebuild lines → paragraphs → headings from text positions.
//
// PDF text has no paragraph markup, only glyph runs placed on a page. So we
// group runs into lines by baseline, then use layout cues to recover
// structure: vertical gaps and first-line indents start paragraphs, larger
// font sizes mark headings, and a line that fills the measure at the bottom
// of a page continues on the next one.
// ---------------------------------------------------------------------------

type PdfLine = {
  page: number;
  /** baseline (PDF space: grows upwards) */
  y: number;
  x0: number;
  x1: number;
  /** font size */
  size: number;
  text: string;
  /** cells were separated by wide gaps (table row) */
  tabular: boolean;
  /** the line started with glyphs that have no unicode mapping */
  lostLead: boolean;
};

type PdfRun = {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
};

/** Most common value after rounding to `step`, weighted. */
function weightedMode(values: [number, number][], step: number): number {
  const counts = new Map<number, number>();
  for (const [v, w] of values) {
    const k = Math.round(v / step) * step;
    counts.set(k, (counts.get(k) ?? 0) + w);
  }
  let best = 0;
  let bestW = -1;
  for (const [k, w] of counts) {
    if (w > bestW) {
      best = k;
      bestW = w;
    }
  }
  return best;
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
  return sorted[i];
}

const BULLET = /^(?:[•●▪◦‣∙·*–-]|\d{1,2}[.)]|[a-z][.)])\s/;
const NUL = /\u0000/g;

/** Group the text runs of one page into lines, splitting off drop caps. */
function pageLines(
  runs: PdfRun[],
  page: number,
): PdfLine[] {
  const rows: PdfRun[][] = [];

  // top to bottom, then left to right
  const sorted = [...runs].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const run of sorted) {
    const row = rows.find(
      (r) => Math.abs(r[0].y - run.y) <= Math.max(2, run.size * 0.25),
    );
    if (row) row.push(run);
    else rows.push([run]);
  }

  const lines: PdfLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let text = "";
    let tabular = false;
    let prevEnd: number | null = null;
    let size = 0;
    for (const r of row) {
      size = Math.max(size, r.size);
      if (prevEnd !== null) {
        const gap = r.x - prevEnd;
        if (gap > r.size * 2.5) {
          tabular = true;
          text += " · ";
        } else if (gap > r.size * 0.15 && !/\s$/.test(text) && !/^\s/.test(r.str)) {
          text += " ";
        }
      }
      text += r.str;
      prevEnd = r.x + r.w;
    }
    const lostLead = /^\s*\u0000/.test(text);
    text = text.replace(NUL, "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    lines.push({
      page,
      y: row[0].y,
      x0: row[0].x,
      x1: prevEnd ?? row[0].x,
      size,
      text,
      tabular,
      lostLead,
    });
  }
  return lines;
}

async function parsePdf(bytes: Uint8Array): Promise<ImportedBook> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);

  // ---- 1. collect text runs per page ------------------------------------
  const pages: PdfRun[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const runs: PdfRun[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [, , c, d, e, f] = item.transform as number[];
      runs.push({
        str: item.str,
        x: e,
        y: f,
        w: item.width,
        size: Math.hypot(c, d) || item.height,
      });
    }
    pages.push(runs);
    page.cleanup();
  }

  // body font size = size carrying the most characters
  const bodySize = weightedMode(
    pages.flat().map((r) => [r.size, r.str.length]),
    0.5,
  );
  if (!bodySize) {
    throw new Error(
      "No selectable text found — this PDF may be scanned images.",
    );
  }

  // ---- 2. lines, with drop caps merged into the line they start ----------
  const lines: PdfLine[] = [];
  pages.forEach((runs, i) => {
    const dropCaps = runs.filter(
      (r) => r.size > bodySize * 2.5 && r.str.trim().length === 1,
    );
    const rest = runs.filter((r) => !dropCaps.includes(r));
    const pl = pageLines(rest, i + 1);
    for (const drop of dropCaps) {
      // the topmost body line beside the letter is the one it begins
      const target = pl
        .filter(
          (l) =>
            l.x0 > drop.x &&
            l.y <= drop.y + drop.size &&
            l.y >= drop.y - bodySize &&
            Math.abs(l.size - bodySize) < 1,
        )
        .sort((a, b) => b.y - a.y)[0];
      // small caps after a drop cap often have no unicode mapping; when the
      // rest of the word is lost, a lone capital would only garble it
      if (target && !target.lostLead) target.text = drop.str.trim() + target.text;
    }
    lines.push(...pl);
  });

  // ---- 3. measure the page layout from body lines -------------------------
  const body = lines.filter((l) => Math.abs(l.size - bodySize) < 1);
  const gaps: [number, number][] = [];
  for (let i = 1; i < body.length; i++) {
    const a = body[i - 1];
    const b = body[i];
    if (a.page === b.page && a.y > b.y) gaps.push([a.y - b.y, 1]);
  }
  const lineGap = weightedMode(gaps, 0.5) || bodySize * 1.3;
  const left = weightedMode(body.map((l) => [l.x0, 1]), 1);
  const right = percentile(
    body.map((l) => l.x1).sort((a, b) => a - b),
    0.9,
  );

  // running headers/footers: the same text at a page's top or bottom edge
  const edgeCounts = new Map<string, number>();
  const edgeKey = (l: PdfLine) => l.text.replace(/\d+/g, "#").toLowerCase();
  const byPage = new Map<number, PdfLine[]>();
  for (const l of lines) {
    const arr = byPage.get(l.page) ?? [];
    arr.push(l);
    byPage.set(l.page, arr);
  }
  for (const arr of byPage.values()) {
    for (const l of new Set([arr[0], arr[arr.length - 1]])) {
      edgeCounts.set(edgeKey(l), (edgeCounts.get(edgeKey(l)) ?? 0) + 1);
    }
  }
  const repeatThreshold = Math.max(3, pdf.numPages * 0.2);
  const isFurniture = (l: PdfLine, arr: PdfLine[]) =>
    (l === arr[0] || l === arr[arr.length - 1]) &&
    (/^\d{1,4}$/.test(l.text) ||
      (edgeCounts.get(edgeKey(l)) ?? 0) >= repeatThreshold);

  const kept = lines.filter((l) => !isFurniture(l, byPage.get(l.page)!));

  // ---- 4. lines → blocks --------------------------------------------------
  type Block = { lines: PdfLine[] };
  const blocks: Block[] = [];
  const isIndented = (l: PdfLine) => {
    const d = l.x0 - left;
    return d > bodySize * 0.8 && d < bodySize * 4;
  };

  for (const cur of kept) {
    const block = blocks[blocks.length - 1];
    const prev = block?.lines[block.lines.length - 1];
    let join = false;
    if (prev && !prev.tabular && !cur.tabular && !BULLET.test(cur.text)) {
      const sameSize = Math.abs(prev.size - cur.size) < 1;
      if (sameSize) {
        if (prev.page === cur.page) {
          const gap = prev.y - cur.y;
          const expected = lineGap * (cur.size / bodySize);
          const newIndent =
            isIndented(cur) && Math.abs(cur.x0 - prev.x0) > 2;
          // a body line that stops well short of the margin ends its
          // paragraph (catches lists/TOCs set without paragraph spacing)
          const prevShort =
            prev.size < bodySize * 1.3 &&
            prev.x1 < right - (right - left) * 0.25;
          join =
            gap > 0 && gap < expected * 1.35 && !newIndent && !prevShort;
        } else {
          // carry over a page break only when the last line filled the
          // measure, i.e. the paragraph was cut mid-flow
          join =
            prev.x1 >= right - bodySize * 2 &&
            Math.abs(cur.x0 - left) < bodySize * 0.8;
        }
      }
    }
    if (join) block.lines.push(cur);
    else blocks.push({ lines: [cur] });
  }

  // ---- 5. blocks → text understood by parseParagraphs --------------------
  const joinLines = (ls: PdfLine[]) =>
    ls.reduce((acc, l) => {
      if (!acc) return l.text;
      // keep a line-end hyphen (compound words), just drop the line break
      return /[-–—/]$/.test(acc) ? acc + l.text : `${acc} ${l.text}`;
    }, "");

  const out: string[] = [];
  for (const b of blocks) {
    const text = joinLines(b.lines).trim();
    if (!text) continue;
    const size = Math.max(...b.lines.map((l) => l.size));
    const heading = size >= bodySize * 1.3 && text.length <= 120;
    out.push(heading ? `# ${text}` : text);
  }

  const text = out.join("\n\n");
  if (!text.trim()) {
    throw new Error(
      "No selectable text found — this PDF may be scanned images.",
    );
  }

  let title: string | undefined;
  let author: string | undefined;
  try {
    const meta = await pdf.getMetadata();
    const info = meta.info as { Title?: string; Author?: string };
    title = info.Title?.trim() || undefined;
    author = info.Author?.trim() || undefined;
  } catch {
    // metadata is optional
  }
  return { title, author, text };
}

/** Extract title/author/text from an uploaded EPUB or PDF file. */
export async function importBookFile(file: File): Promise<ImportedBook> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.toLowerCase();

  if (name.endsWith(".epub") || file.type === "application/epub+zip") {
    return parseEpub(bytes);
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    return parsePdf(bytes);
  }
  throw new Error("Unsupported file — upload an EPUB or PDF.");
}
