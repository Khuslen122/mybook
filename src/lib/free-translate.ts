// Free, keyless lookup: MyMemory for English → Mongolian translation and
// dictionaryapi.dev for English definitions, pronunciation and part of
// speech. Both allow requests straight from the browser, so each reader
// spends their own daily quota; the server route uses the same code as a
// fallback.

import type { Lookup, Sense } from "./types";

const MYMEMORY = "https://api.mymemory.translated.net/get";
const DICTIONARY = "https://api.dictionaryapi.dev/api/v2/entries/en/";
// MyMemory rejects queries over 500 bytes
const CHUNK = 450;
const PER_POS = 3;
const MAX_POS = 3;

const POS_MN: Record<string, string> = {
  noun: "нэр үг",
  verb: "үйл үг",
  adjective: "тэмдэг нэр",
  adverb: "дайвар үг",
  pronoun: "төлөөний үг",
  preposition: "угтвар үг",
  conjunction: "холбоос үг",
  interjection: "аялга үг",
};

export class QuotaError extends Error {}

export async function freeTranslate(
  text: string,
  context: string,
  { dictionary = true }: { dictionary?: boolean } = {},
): Promise<Lookup> {
  if (text.split(/\s+/).length > 3) {
    return { kind: "passage", text, translation: await translateLong(text) };
  }

  const sentence = sentenceAround(text, context);
  const [meaning, sentenceMn, dict] = await Promise.all([
    translate(text),
    sentence && sentence !== text ? translateLong(sentence) : undefined,
    dictionary ? lookup(text) : null,
  ]);

  return {
    kind: "word",
    text,
    meaning,
    phonetic: dict?.phonetic,
    pos: dict?.pos ?? [],
    sentence: sentenceMn ? (sentence ?? undefined) : undefined,
    sentenceMn,
    senses: dict?.senses,
  };
}

export async function translate(q: string): Promise<string> {
  const url = `${MYMEMORY}?${new URLSearchParams({ q, langpair: "en|mn" })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (res.status === 429) throw new QuotaError();
  if (!res.ok) throw new Error(`MyMemory ${res.status}`);
  const data = (await res.json()) as {
    responseStatus: number | string;
    quotaFinished?: boolean;
    responseData?: { translatedText?: string };
  };
  const out = data.responseData?.translatedText ?? "";
  if (data.quotaFinished || /MYMEMORY WARNING/i.test(out))
    throw new QuotaError();
  if (Number(data.responseStatus) !== 200 || !out) {
    throw new Error(`MyMemory status ${data.responseStatus}`);
  }
  return out;
}

/**
 * Translates several short lines, packing as many as fit into each request
 * as a numbered list (MyMemory keeps the numbering and line breaks).
 */
export async function translateLines(lines: string[]): Promise<string[]> {
  const out: string[] = new Array(lines.length).fill("");
  let batch: number[] = [];
  const flush = async () => {
    if (!batch.length) return;
    const q = batch.map((i, n) => `${n + 1}. ${lines[i]}`).join("\n");
    const got = (await translate(q)).split("\n");
    batch.forEach((i, n) => {
      const line =
        got.find((l) => l.trim().startsWith(`${n + 1}.`)) ?? got[n] ?? "";
      out[i] = line.replace(/^\s*\d+\.\s*/, "").trim();
    });
    batch = [];
  };
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    const len = lines[i].length + 5;
    if (size + len > CHUNK) {
      await flush();
      size = 0;
    }
    batch.push(i);
    size += len;
  }
  await flush();
  return out;
}

/** Translates text of any length, a few sentences at a time. */
async function translateLong(text: string): Promise<string> {
  const parts: string[] = [];
  for (const chunk of chunks(text)) parts.push(await translate(chunk));
  return parts.join(" ");
}

function chunks(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const s of sentences(text)) {
    // a single over-long sentence is split on word boundaries
    const pieces =
      s.length > CHUNK
        ? (s.match(new RegExp(`.{1,${CHUNK}}(\\s|$)`, "g")) ?? [s])
        : [s];
    for (const p of pieces) {
      if (cur && (cur + " " + p).length > CHUNK) {
        out.push(cur);
        cur = p.trim();
      } else {
        cur = cur ? `${cur} ${p.trim()}` : p.trim();
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?…]["”’']?)\s+/).filter((s) => s.trim());
}

/** The sentence of the paragraph that contains the selected word. */
function sentenceAround(text: string, context: string): string | null {
  if (!context) return null;
  const needle = text.toLowerCase();
  return (
    sentences(context).find((s) => s.toLowerCase().includes(needle)) ?? null
  );
}

type DictEntry = {
  phonetic?: string;
  phonetics?: { text?: string }[];
  meanings?: {
    partOfSpeech?: string;
    definitions?: { definition?: string; example?: string }[];
  }[];
};

/** Dictionary entry for a word, trying its base form if needed. */
async function lookup(text: string) {
  const word = text.toLowerCase().replace(/[’']s$/, "");
  for (const form of [word, ...baseForms(word)]) {
    const data = await fetchEntry(form);
    if (data) return summarize(data);
  }
  return null;
}

async function fetchEntry(word: string): Promise<DictEntry[] | null> {
  try {
    const res = await fetch(DICTIONARY + encodeURIComponent(word), {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as DictEntry[];
    return Array.isArray(data) && data.length ? data : null;
  } catch {
    return null;
  }
}

/** Guesses at the dictionary form: "stopped" → "stop", "cities" → "city". */
function baseForms(w: string): string[] {
  if (w.includes(" ")) return [];
  const out: string[] = [];
  const add = (s: string) => s.length > 2 && !out.includes(s) && out.push(s);
  if (w.endsWith("ies")) add(w.slice(0, -3) + "y");
  if (w.endsWith("ied")) add(w.slice(0, -3) + "y");
  if (w.endsWith("es")) add(w.slice(0, -2));
  if (w.endsWith("s")) add(w.slice(0, -1));
  for (const suf of ["ed", "ing", "er", "est", "ly"]) {
    if (!w.endsWith(suf)) continue;
    const stem = w.slice(0, -suf.length);
    add(stem);
    add(stem + "e");
    if (/(.)\1$/.test(stem)) add(stem.slice(0, -1)); // "stopped" → "stop"
  }
  return out.slice(0, 4);
}

function summarize(data: DictEntry[]) {
  const first = data.find((e) => e.phonetic || e.phonetics?.some((p) => p.text));
  const phonetic =
    first?.phonetic ?? first?.phonetics?.find((p) => p.text)?.text;

  // merge entries with the same part of speech, keep the first few of each
  const groups = new Map<string, Sense[]>();
  for (const m of data.flatMap((e) => e.meanings ?? [])) {
    const pos = POS_MN[m.partOfSpeech ?? ""] ?? m.partOfSpeech ?? "";
    if (!groups.has(pos)) {
      if (groups.size >= MAX_POS) continue;
      groups.set(pos, []);
    }
    const list = groups.get(pos)!;
    for (const d of m.definitions ?? []) {
      if (list.length >= PER_POS || !d.definition) continue;
      list.push({ pos, en: d.definition, example: d.example });
    }
  }
  return {
    phonetic,
    pos: [...groups.keys()].filter(Boolean),
    senses: [...groups.values()].flat(),
  };
}
