// Free, keyless lookup: MyMemory for English → Mongolian translation and
// dictionaryapi.dev for pronunciation / part of speech.

import type { Lookup } from "./types";

const MYMEMORY = "https://api.mymemory.translated.net/get";
const DICTIONARY = "https://api.dictionaryapi.dev/api/v2/entries/en/";
// MyMemory rejects queries over 500 bytes
const CHUNK = 450;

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
): Promise<Lookup> {
  if (text.split(/\s+/).length > 3) {
    return { kind: "passage", text, translation: await translateLong(text) };
  }

  const sentence = sentenceAround(text, context);
  const [meaning, sentenceMn, dict] = await Promise.all([
    translate(text),
    sentence && sentence !== text ? translateLong(sentence) : undefined,
    text.split(/\s+/).length === 1 ? lookup(text) : null,
  ]);

  return {
    kind: "word",
    text,
    meaning,
    phonetic: dict?.phonetic,
    pos: dict?.pos ?? [],
    sentence: sentenceMn ? (sentence ?? undefined) : undefined,
    sentenceMn,
  };
}

async function translate(q: string): Promise<string> {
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

async function lookup(word: string) {
  try {
    const res = await fetch(
      DICTIONARY + encodeURIComponent(word.toLowerCase()),
      {
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      phonetic?: string;
      phonetics?: { text?: string }[];
      meanings?: { partOfSpeech?: string }[];
    }[];
    const entry = data[0];
    if (!entry) return null;
    const phonetic =
      entry.phonetic ?? entry.phonetics?.find((p) => p.text)?.text;
    const pos = [
      ...new Set(
        data
          .flatMap((e) => e.meanings ?? [])
          .map((m) => POS_MN[m.partOfSpeech ?? ""] ?? m.partOfSpeech),
      ),
    ].filter((p): p is string => !!p);
    return { phonetic, pos };
  } catch {
    return null;
  }
}
