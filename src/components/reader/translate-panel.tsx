"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BookMarked,
  Check,
  ChevronUp,
  Languages,
  Loader2,
  RotateCw,
  Star,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { speak } from "@/lib/speech";
import { useReader, wordKey } from "@/store/reader";
import {
  QuotaError,
  freeTranslate,
  translateLines,
} from "@/lib/free-translate";
import type { Lookup, SavedWord } from "@/lib/types";
import { LOOKUP_EVENT, type LookupDetail } from "./saved-highlights";

type Entry = {
  id: number;
  text: string;
  context: string;
  status: "loading" | "done" | "error";
  /** structured result from the free translator, or from a saved word */
  result?: Lookup;
  /** streamed text from Claude, when an API key is configured */
  answer?: string;
  error?: string;
};

type Anchor = {
  x: number;
  y: number;
  /** touch screen: the button sits in a fixed spot at the top instead of
   * next to the selection, where the phone's own Copy/Share menu and
   * selection handles would cover it */
  touch: boolean;
  text: string;
  context: string;
};

const MAX_SELECTION = 1500;
const HISTORY = 25;

// lookups already fetched, kept between visits so repeats cost no quota
type Cached = Pick<Entry, "result" | "answer">;
const CACHE_KEY = "nw-lookups";
const CACHE_SIZE = 300;
let cache: Map<string, Cached> | null = null;
const cacheKey = (text: string, context: string) =>
  `${wordKey(text)}\u0000${context}`;

function lookups(): Map<string, Cached> {
  if (!cache) {
    cache = new Map();
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) cache = new Map(JSON.parse(raw) as [string, Cached][]);
    } catch {}
  }
  return cache;
}

function remember(key: string, value: Cached) {
  const c = lookups();
  c.delete(key);
  c.set(key, value);
  while (c.size > CACHE_SIZE) c.delete(c.keys().next().value!);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify([...c]));
  } catch {}
}

function fromSaved(w: SavedWord): Lookup {
  return {
    kind: "word",
    text: w.text,
    meaning: w.meaning,
    phonetic: w.phonetic,
    pos: w.pos ?? [],
    sentence: w.sentence,
    sentenceMn: w.sentenceMn,
    senses: w.senses,
  };
}

/**
 * Select a word or passage in the book, then tap "Орчуулах" (or press `d`)
 * to see a Mongolian translation in a side panel. Words can be saved to
 * "Миний үгс" and read aloud.
 */
export function TranslatePanel({
  open,
  onOpenChange: setOpen,
  bookId,
  title,
  author,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookId: string;
  title: string;
  author: string;
}) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  // phones: the sheet shrinks to a small bar while the reader scrolls on
  const [mini, setMini] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const anchorRef = useRef(anchor);
  useEffect(() => {
    anchorRef.current = anchor;
  }, [anchor]);
  const nextId = useRef(1);
  const savedCount = useReader((s) => Object.keys(s.words).length);

  // let the page make room for the panel on wide screens
  useEffect(() => {
    document.body.classList.toggle("panel-open", open);
    return () => document.body.classList.remove("panel-open");
  }, [open]);

  // phones: shrink the sheet once the page scrolls or the book is tapped,
  // so it never sits over the text being read
  useEffect(() => {
    if (!open || mini) return;
    const phone = () => isTouch() && !isWide();
    const start = window.scrollY;
    const onScroll = () => {
      if (phone() && Math.abs(window.scrollY - start) > 40) setMini(true);
    };
    const onDown = (e: PointerEvent) => {
      if (
        phone() &&
        e.pointerType !== "mouse" &&
        (e.target as Element | null)?.closest?.("article.reading")
      ) {
        setMini(true);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, mini]);

  // set while a finger/mouse is on the floating button, so the selection
  // collapsing under the tap doesn't remove the button before its click
  const pressingRef = useRef(false);

  // watch the selection inside the book text
  useEffect(() => {
    let mouseDown = false;
    let timer = 0;

    const update = () => {
      if (pressingRef.current || mouseDown) return;
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? "";
      if (
        !sel ||
        sel.rangeCount === 0 ||
        !text ||
        text.length > MAX_SELECTION
      ) {
        setAnchor(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const startEl = elementOf(range.startContainer);
      const article = startEl?.closest("article.reading");
      if (!article || !article.contains(range.endContainer)) {
        setAnchor(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      const para = startEl?.closest("p, h2");
      setAnchor({
        x: rect.left + rect.width / 2,
        y: Math.max(rect.top - 50, 8),
        touch: isTouch(),
        text,
        context: para?.textContent ?? "",
      });
    };
    const schedule = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, ms);
    };

    // phones change the selection with long-press and drag handles, which
    // only fire `selectionchange`; wait for it to settle before showing
    const onSelectionChange = () => schedule(250);
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") mouseDown = true;
    };
    const onUp = () => {
      mouseDown = false;
      schedule(10);
    };
    // keep the desktop button next to the selection while the page scrolls
    const onScroll = () => {
      if (!isTouch()) schedule(80);
    };

    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("keyup", onUp);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("keyup", onUp);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const run = useCallback(
    async (id: number, text: string, context: string) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const patch = (p: Partial<Entry>) =>
        setEntries((es) => es.map((e) => (e.id === id ? { ...e, ...p } : e)));
      const fail = (error: string) => patch({ status: "error", error });

      // straight from the browser first: the dictionary only answers there,
      // and each reader spends their own daily quota
      let quota = false;
      try {
        const result = await freeTranslate(text, context);
        remember(cacheKey(text, context), { result });
        return patch({ status: "done", result });
      } catch (err) {
        quota = err instanceof QuotaError;
      }
      if (ctrl.signal.aborted) return;

      try {
        const res = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, context, title, author }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          return fail(
            (await res.text()) || (quota ? QUOTA_MESSAGE : "Алдаа гарлаа."),
          );
        }

        if (res.headers.get("content-type")?.includes("application/json")) {
          const result = (await res.json()) as Lookup;
          remember(cacheKey(text, context), { result });
          return patch({ status: "done", result });
        }

        // plain text: an error message, or Claude's answer as it streams
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let answer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          answer += decoder.decode(value, { stream: true });
          if (!answer.trimStart().startsWith("⚠️")) patch({ answer });
        }
        if (answer.includes("⚠️")) {
          return fail(answer.replace(/^[\s\S]*?⚠️\s*/, ""));
        }
        remember(cacheKey(text, context), { answer });
        patch({ status: "done", answer });
      } catch (err) {
        if (ctrl.signal.aborted) return;
        console.error(err);
        fail("Сервертэй холбогдож чадсангүй.");
      }
    },
    [title, author],
  );

  const translate = useCallback(
    (text: string, context: string) => {
      const id = nextId.current++;
      const saved = useReader.getState().words[wordKey(text)];
      const hit = lookups().get(cacheKey(text, context));
      const entry: Entry = hit
        ? { id, text, context, status: "done", ...hit }
        : saved
          ? { id, text, context, status: "done", result: fromSaved(saved) }
          : { id, text, context, status: "loading" };

      setEntries((es) => [
        entry,
        ...es
          .filter((e) => wordKey(e.text) !== wordKey(text))
          .slice(0, HISTORY - 1),
      ]);
      setOpen(true);
      setMini(false);
      setAnchor(null);
      window.getSelection()?.removeAllRanges();
      if (entry.status === "loading") void run(id, text, context);
    },
    [run, setOpen],
  );

  /** keeps translated definitions with the entry and in the cache */
  const updateResult = (e: Entry, result: Lookup) => {
    setEntries((es) => es.map((x) => (x.id === e.id ? { ...x, result } : x)));
    remember(cacheKey(e.text, e.context), { result });
  };

  const retry = (e: Entry) => {
    setEntries((es) =>
      es.map((x) =>
        x.id === e.id
          ? { ...x, status: "loading", error: undefined, answer: undefined }
          : x,
      ),
    );
    void run(e.id, e.text, e.context);
  };

  // lookups requested elsewhere (clicking an underlined saved word)
  useEffect(() => {
    const onLookup = (e: Event) => {
      const { text, context } = (e as CustomEvent<LookupDetail>).detail;
      translate(text, context);
    };
    window.addEventListener(LOOKUP_EVENT, onLookup);
    return () => window.removeEventListener(LOOKUP_EVENT, onLookup);
  }, [translate]);

  // keyboard: `d` looks up the selection, `s` speaks it, Escape closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.ctrlKey || e.metaKey) {
        return;
      }
      const a = anchorRef.current;
      if ((e.key === "d" || e.key === "D") && a) {
        e.preventDefault();
        translate(a.text, a.context);
      } else if ((e.key === "s" || e.key === "S") && a) {
        e.preventDefault();
        speak(a.text);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [translate, setOpen]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const [latest, ...older] = entries;

  return (
    <>
      <AnimatePresence>
        {anchor && (
          <motion.div
            key="translate-btn"
            initial={{ opacity: 0, y: anchor.touch ? -6 : 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            onPointerDown={(e) => {
              pressingRef.current = true;
              // keep the selection alive while clicking (desktop)
              e.preventDefault();
              window.setTimeout(() => (pressingRef.current = false), 1500);
            }}
            onMouseDown={(e) => e.preventDefault()}
            style={
              anchor.touch
                ? undefined
                : {
                    left: Math.min(
                      Math.max(anchor.x, 100),
                      window.innerWidth - 100,
                    ),
                    top: anchor.y,
                  }
            }
            className={cn(
              "fixed z-[70] flex touch-manipulation select-none items-center overflow-hidden rounded-full border bg-(--reading-elev) text-sm font-medium text-(--reading-fg)",
              anchor.touch
                ? "left-1/2 top-[calc(env(safe-area-inset-top)+4rem)] -translate-x-1/2 border-(--reading-gold) shadow-[0_10px_30px_rgba(0,0,0,0.25)]"
                : "-translate-x-1/2 border-(--reading-rule) shadow-[0_8px_24px_rgba(0,0,0,0.18)]",
            )}
          >
            <button
              data-translate-selection
              onClick={() => {
                pressingRef.current = false;
                translate(anchor.text, anchor.context);
              }}
              title="Орчуулах (D)"
              className="flex min-w-0 items-center gap-1.5 py-2.5 pl-4 pr-3 transition-colors hover:bg-(--reading-sel) md:py-1.5 md:pl-3.5"
            >
              <Languages className="size-4 shrink-0 text-(--reading-gold)" />
              {anchor.touch && (
                <span className="max-w-[7.5rem] truncate font-serif italic text-(--reading-soft)">
                  {anchor.text}
                </span>
              )}
              <span className="shrink-0">Орчуулах</span>
            </button>
            <span className="h-5 w-px shrink-0 bg-(--reading-rule)" />
            <button
              onClick={() => {
                pressingRef.current = false;
                speak(anchor.text);
              }}
              aria-label="Сонсох"
              title="Сонсох (S)"
              className="shrink-0 py-2.5 pl-3 pr-4 transition-colors hover:bg-(--reading-sel) md:py-1.5 md:pl-2.5 md:pr-3"
            >
              <Volume2 className="size-4 text-(--reading-soft)" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && mini && latest ? (
          <motion.div
            key="translate-mini"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-[65] flex items-center rounded-2xl border border-(--reading-rule) bg-(--reading-elev) text-(--reading-fg) shadow-[0_8px_30px_rgba(0,0,0,0.18)]"
          >
            <button
              onClick={() => setMini(false)}
              aria-label="Орчуулгыг дэлгэх"
              className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 text-left"
            >
              <Languages className="size-4 shrink-0 text-(--reading-gold)" />
              <span className="min-w-0 flex-1 truncate text-sm">
                <span className="font-serif font-medium">{latest.text}</span>
                <span className="text-(--reading-soft)">
                  {" "}
                  — {summary(latest)}
                </span>
              </span>
              <ChevronUp className="size-4 shrink-0 text-(--reading-soft)" />
            </button>
            <button
              onClick={() => setOpen(false)}
              aria-label="Хаах"
              className="shrink-0 py-3 pl-2 pr-4 text-(--reading-soft)"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        ) : open ? (
          <motion.aside
            key="translate-panel"
            initial={sheetFrom()}
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={sheetFrom()}
            transition={{ duration: 0.22, ease: "easeOut" }}
            aria-label="Орчуулга"
            className="fixed inset-x-0 bottom-0 z-[65] flex max-h-[62svh] flex-col pb-[env(safe-area-inset-bottom)] rounded-t-2xl border border-(--reading-rule) bg-(--reading-elev) text-(--reading-fg) shadow-[0_-8px_30px_rgba(0,0,0,0.15)] md:inset-x-auto md:right-0 md:top-0 md:max-h-none md:w-[380px] md:rounded-none md:border-y-0 md:border-r-0 md:shadow-[-8px_0_30px_rgba(0,0,0,0.06)]"
          >
            <button
              onClick={() => (isWide() ? setOpen(false) : setMini(true))}
              aria-label="Жижигрүүлэх"
              className="mx-auto flex h-5 w-16 shrink-0 items-end justify-center md:hidden"
            >
              <span className="h-1 w-10 rounded-full bg-(--reading-rule)" />
            </button>
            <header className="flex items-center justify-between gap-2 px-5 pb-3 pt-2.5 md:pt-4">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-(--reading-sel)">
                  <Languages className="size-4 text-(--reading-gold)" />
                </span>
                <h2 className="text-[0.95rem] font-semibold">Орчуулга</h2>
              </div>
              <div className="flex items-center gap-1">
                <Link
                  href="/words"
                  className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-(--reading-soft) transition-colors hover:bg-(--reading-sel) hover:text-(--reading-fg)"
                >
                  <BookMarked className="size-3.5" />
                  Миний үгс
                  {savedCount > 0 && (
                    <span className="rounded-full bg-(--reading-gold) px-1.5 text-[0.65rem] font-semibold leading-4 text-(--reading-bg)">
                      {savedCount}
                    </span>
                  )}
                </Link>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="Хаах"
                  title="Хаах (Esc)"
                  className="rounded-full p-1.5 text-(--reading-soft) transition-colors hover:bg-(--reading-sel) hover:text-(--reading-fg)"
                >
                  <X className="size-4" />
                </button>
              </div>
            </header>

            <ScrollArea>
              {!latest ? (
                <EmptyState />
              ) : (
                <>
                  <EntryCard
                    key={latest.id}
                    entry={latest}
                    bookId={bookId}
                    bookTitle={title}
                    onRetry={() => retry(latest)}
                    onResult={(r) => updateResult(latest, r)}
                  />
                  {older.length > 0 && (
                    <section className="mt-6">
                      <h3 className="mb-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-(--reading-soft)">
                        Өмнө хайсан
                      </h3>
                      <ul className="-mx-2">
                        {older.map((e) => (
                          <li key={e.id}>
                            <button
                              onClick={() =>
                                setEntries((es) => [
                                  e,
                                  ...es.filter((x) => x.id !== e.id),
                                ])
                              }
                              className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-(--reading-sel)"
                            >
                              <span className="max-w-[55%] shrink-0 truncate font-serif font-medium">
                                {e.text}
                              </span>
                              <span className="truncate text-xs text-(--reading-soft)">
                                {summary(e)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              )}
            </ScrollArea>

            <footer className="hidden border-t border-(--reading-rule) px-5 py-2.5 text-[0.7rem] text-(--reading-soft) md:block">
              Үг сонгоод <Kbd>D</Kbd> орчуулах · <Kbd>S</Kbd> сонсох ·{" "}
              <Kbd>Esc</Kbd> хаах
            </footer>
          </motion.aside>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function EntryCard({
  entry,
  bookId,
  bookTitle,
  onRetry,
  onResult,
}: {
  entry: Entry;
  bookId: string;
  bookTitle: string;
  onRetry: () => void;
  onResult: (r: Lookup) => void;
}) {
  const key = wordKey(entry.text);
  const saved = useReader((s) => s.words[key]);
  const saveWord = useReader((s) => s.saveWord);
  const removeWord = useReader((s) => s.removeWord);
  const editWord = useReader((s) => s.editWord);
  const r = entry.result;
  const senses = r?.kind === "word" ? (r.senses ?? []) : [];

  // the dictionary meaning the reader picked as the right one here
  const [chosen, setChosen] = useState<number | null>(() => {
    const i = senses.findIndex((x) => x.mn && x.mn === saved?.meaning);
    return i >= 0 ? i : null;
  });
  const [busy, setBusy] = useState<number | "all" | null>(null);

  const meaning =
    saved?.meaning ??
    (chosen !== null ? senses[chosen]?.mn : undefined) ??
    (r?.kind === "word" ? r.meaning : "");

  const canSave =
    entry.status === "done" &&
    entry.text.split(/\s+/).length <= 4 &&
    (r?.kind === "word" || Boolean(entry.answer));

  const save = () => {
    if (r?.kind === "word") {
      saveWord({
        text: entry.text,
        meaning,
        phonetic: r.phonetic,
        pos: r.pos,
        sentence: r.sentence,
        sentenceMn: r.sentenceMn,
        senses: r.senses,
        bookId,
        bookTitle,
      });
    } else if (entry.answer) {
      saveWord({
        text: entry.text,
        meaning: meaningFromAnswer(entry.answer),
        sentence: sentenceOf(entry.text, entry.context),
        bookId,
        bookTitle,
      });
    }
    toast("Миний үгст хадгалагдлаа ★");
  };
  const toggleSave = () => {
    if (!saved) return save();
    removeWord(key);
    toast("Миний үгсээс хасагдлаа");
  };

  /** Mongolian for some of the definitions, in one request. */
  const translateSenses = async (which: number[], mark: number | "all") => {
    if (r?.kind !== "word" || !which.length) return null;
    setBusy(mark);
    try {
      const out = await translateLines(which.map((i) => senses[i].en));
      const next = senses.map((x, i) =>
        which.includes(i) ? { ...x, mn: out[which.indexOf(i)] || x.mn } : x,
      );
      onResult({ ...r, senses: next });
      return next;
    } catch (err) {
      toast(err instanceof QuotaError ? QUOTA_MESSAGE : "Орчуулж чадсангүй.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const pick = async (i: number) => {
    const list = senses[i].mn ? senses : await translateSenses([i], i);
    const mn = list?.[i]?.mn;
    if (!mn) return;
    setChosen(i);
    if (saved) {
      editWord(key, { meaning: mn });
      toast("Утгыг шинэчиллээ");
    }
  };

  const isPassage = r?.kind === "passage" || entry.text.split(/\s+/).length > 3;
  const untranslated = senses.flatMap((x, i) => (x.mn ? [] : [i]));

  return (
    <motion.article
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className="rounded-2xl border border-(--reading-rule) bg-(--reading-bg) p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className={cn(
              "font-serif text-(--reading-fg)",
              isPassage
                ? "line-clamp-4 text-[0.95rem] italic leading-relaxed text-(--reading-soft)"
                : "text-[1.7rem] font-medium leading-tight tracking-tight",
            )}
          >
            {isPassage ? `“${entry.text}”` : entry.text}
          </p>
          {r?.kind === "word" && (r.phonetic || r.pos.length > 0) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {r.phonetic && (
                <span className="font-mono text-xs text-(--reading-soft)">
                  {r.phonetic}
                </span>
              )}
              {r.pos.map((p) => (
                <span
                  key={p}
                  className="rounded-full bg-(--reading-sel) px-2 py-0.5 text-[0.68rem] font-medium text-(--reading-fg)"
                >
                  {p}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          <IconButton label="Сонсох" onClick={() => speak(entry.text)}>
            <Volume2 className="size-4" />
          </IconButton>
          {canSave && (
            <IconButton
              label={saved ? "Хадгалснаас хасах" : "Миний үгст хадгалах"}
              onClick={toggleSave}
              active={Boolean(saved)}
            >
              <Star className={cn("size-4", saved && "fill-current")} />
            </IconButton>
          )}
        </div>
      </div>

      <div className="mt-4">
        {entry.status === "error" ? (
          <div className="rounded-xl bg-red-500/10 px-3 py-2.5 text-sm text-red-600 dark:text-red-400">
            {entry.error}
            <button
              onClick={onRetry}
              className="mt-1.5 flex items-center gap-1.5 text-xs font-medium underline-offset-2 hover:underline"
            >
              <RotateCw className="size-3.5" />
              Дахин оролдох
            </button>
          </div>
        ) : entry.status === "loading" && !entry.answer ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm text-(--reading-soft)">
              <Loader2 className="size-4 animate-spin" />
              Орчуулж байна…
            </div>
            <div className="h-3 w-3/4 animate-pulse rounded bg-(--reading-sel)" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-(--reading-sel)" />
          </div>
        ) : r?.kind === "word" ? (
          <>
            <Label>Утга</Label>
            <p className="text-lg font-medium leading-snug">{meaning}</p>
            {r.sentence && r.sentenceMn && (
              <div className="mt-4 border-l-2 border-(--reading-gold) pl-3">
                <Label>Өгүүлбэрт</Label>
                <p className="font-serif text-[0.92rem] leading-relaxed text-(--reading-soft)">
                  <Marked text={r.sentence} word={entry.text} />
                </p>
                <p className="mt-1.5 text-[0.9rem] leading-relaxed">
                  {r.sentenceMn}
                </p>
              </div>
            )}

            {senses.length > 0 && (
              <section className="mt-5" aria-label="Тайлбар толь">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <Label>Тайлбар толь</Label>
                  {untranslated.length > 0 && (
                    <button
                      onClick={() => void translateSenses(untranslated, "all")}
                      disabled={busy !== null}
                      className="mb-1 flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem] font-medium text-(--reading-gold) transition-colors hover:bg-(--reading-sel) disabled:opacity-60"
                    >
                      {busy === "all" && (
                        <Loader2 className="size-3 animate-spin" />
                      )}
                      Бүгдийг монголоор
                    </button>
                  )}
                </div>
                <p className="mb-2 text-[0.72rem] leading-snug text-(--reading-soft)">
                  Энэ өгүүлбэрт тохирох утга дээр нь дарж сонгоорой.
                </p>
                <ol className="space-y-1">
                  {senses.map((x, i) => (
                    <li key={i}>
                      {(i === 0 || senses[i - 1].pos !== x.pos) && x.pos && (
                        <p
                          className={cn(
                            "mb-1 font-serif text-[0.8rem] italic text-(--reading-soft)",
                            i > 0 && "mt-3",
                          )}
                        >
                          {x.pos}
                        </p>
                      )}
                      <button
                        onClick={() => void pick(i)}
                        disabled={busy !== null}
                        aria-pressed={chosen === i}
                        className={cn(
                          "flex w-full gap-2 rounded-xl border px-3 py-2 text-left transition-colors",
                          chosen === i
                            ? "border-(--reading-gold) bg-(--reading-sel)"
                            : "border-transparent hover:bg-(--reading-sel)",
                        )}
                      >
                        <span className="mt-px w-4 shrink-0 text-xs font-semibold text-(--reading-gold)">
                          {busy === i ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : chosen === i ? (
                            <Check className="size-3.5" />
                          ) : (
                            `${senses.slice(0, i + 1).filter((y) => y.pos === x.pos).length}.`
                          )}
                        </span>
                        <span className="min-w-0 text-[0.85rem] leading-snug">
                          <span className="font-serif">{x.en}</span>
                          {x.example && (
                            <span className="mt-0.5 block font-serif text-[0.8rem] italic text-(--reading-soft)">
                              “{x.example}”
                            </span>
                          )}
                          {x.mn && (
                            <span className="mt-1 block font-medium">
                              {x.mn}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </>
        ) : r?.kind === "passage" ? (
          <>
            <Label>Орчуулга</Label>
            <p className="text-[0.95rem] leading-relaxed">{r.translation}</p>
          </>
        ) : (
          <Answer text={entry.answer ?? ""} />
        )}
      </div>

      {canSave &&
        (saved ? (
          <div className="mt-5 border-t border-(--reading-rule) pt-4">
            <label
              htmlFor={`note-${key}`}
              className="mb-1 block text-[0.66rem] font-semibold uppercase tracking-[0.1em] text-(--reading-gold)"
            >
              Миний тэмдэглэл
            </label>
            <textarea
              id={`note-${key}`}
              value={saved.note ?? ""}
              onChange={(e) => editWord(key, { note: e.target.value })}
              rows={2}
              placeholder="Жишээ нь: суудалдаа бүсээ бүсэлсэн гэсэн утгаар…"
              className="w-full resize-none rounded-xl border border-(--reading-rule) bg-(--reading-elev) px-3 py-2 text-[0.9rem] leading-relaxed outline-none transition-colors placeholder:text-(--reading-soft)/70 focus:border-(--reading-gold)"
            />
            <p className="mt-1.5 flex items-center gap-1 text-[0.72rem] text-(--reading-soft)">
              <Check className="size-3.5 text-(--reading-gold)" />
              <Link href="/words" className="hover:underline">
                Миний үгс
              </Link>
              -т хадгалагдсан
            </p>
          </div>
        ) : (
          <button
            onClick={save}
            data-save-word
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-(--reading-gold) px-4 py-2.5 text-sm font-semibold text-(--reading-bg) transition-opacity hover:opacity-90"
          >
            <Star className="size-4" />
            Үгээ хадгалах
          </button>
        ))}
    </motion.article>
  );
}

/** Scrolls on its own, but lets a swipe reach the page when it can't. */
function ScrollArea({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setScrolls(el.scrollHeight > el.clientHeight + 1);
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    const mo = new MutationObserver(() => {
      for (const c of Array.from(el.children)) ro.observe(c);
      check();
    });
    mo.observe(el, { childList: true, subtree: true });
    check();
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
  return (
    <div
      ref={ref}
      className={cn(
        "flex-1 overflow-y-auto px-5 pb-5",
        scrolls && "overscroll-contain",
      )}
    >
      {children}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="mt-6 rounded-2xl border border-dashed border-(--reading-rule) p-6 text-center">
      <Languages className="mx-auto mb-3 size-7 text-(--reading-gold)" />
      <p className="text-sm leading-relaxed text-(--reading-soft)">
        Номноос мэдэхгүй үг, өгүүлбэрээ сонгоод <b>Орчуулах</b> дээр дарна уу.
        Утсан дээр үгэн дээр удаан дарж сонгоно. Хадгалсан үгс тань номон дээр
        доогуур зураастай харагдана.
      </p>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        "flex size-8 items-center justify-center rounded-full border border-(--reading-rule) bg-(--reading-elev) transition-colors hover:border-(--reading-gold) hover:text-(--reading-gold)",
        active ? "text-(--reading-gold)" : "text-(--reading-soft)",
      )}
    >
      {children}
    </button>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-1 text-[0.66rem] font-semibold uppercase tracking-[0.1em] text-(--reading-gold)">
      {children}
    </p>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-(--reading-rule) bg-(--reading-bg) px-1 font-mono text-[0.65rem] text-(--reading-fg)">
      {children}
    </kbd>
  );
}

/** The sentence with the looked-up word highlighted. */
function Marked({ text, word }: { text: string; word: string }) {
  const i = text.toLowerCase().indexOf(word.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-sm bg-(--reading-sel) px-0.5 text-(--reading-fg)">
        {text.slice(i, i + word.length)}
      </mark>
      {text.slice(i + word.length)}
    </>
  );
}

/** Renders Claude's reply: one line per row, with **bold** labels. */
function Answer({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-[0.92rem] leading-relaxed">
      {text
        .split("\n")
        .filter((l) => l.trim())
        .map((line, i) => (
          <p key={i}>
            {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
              part.startsWith("**") && part.endsWith("**") ? (
                <strong key={j} className="font-semibold">
                  {part.slice(2, -2)}
                </strong>
              ) : (
                <Fragment key={j}>{part}</Fragment>
              ),
            )}
          </p>
        ))}
    </div>
  );
}

const QUOTA_MESSAGE =
  "Өнөөдрийн үнэгүй орчуулгын хязгаар дууслаа. Маргааш дахин оролдоно уу.";

function summary(e: Entry): string {
  if (e.status === "loading") return "…";
  if (e.status === "error") return "алдаа";
  const saved = useReader.getState().words[wordKey(e.text)];
  if (saved) return saved.meaning;
  if (e.result?.kind === "word") return e.result.meaning;
  if (e.result?.kind === "passage") return e.result.translation;
  return meaningFromAnswer(e.answer ?? "");
}

function meaningFromAnswer(answer: string): string {
  const line =
    answer.split("\n").find((l) => /^\*\*(Утга|Орчуулга):\*\*/.test(l)) ??
    answer.split("\n").find((l) => l.trim()) ??
    "";
  return line
    .replace(/\*\*[^*]+:\*\*\s*/, "")
    .replace(/\*\*/g, "")
    .trim();
}

function sentenceOf(word: string, context: string): string | undefined {
  const w = word.toLowerCase();
  return context
    .split(/(?<=[.!?…]["”’']?)\s+/)
    .find((s) => s.toLowerCase().includes(w));
}

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;
const isWide = () => window.matchMedia("(min-width: 768px)").matches;

/** Slide in from the right on desktop, up from the bottom on phones. */
function sheetFrom() {
  const wide =
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 768px)").matches;
  return wide ? { x: 32, y: 0, opacity: 0 } : { x: 0, y: 40, opacity: 0 };
}

function elementOf(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE
    ? (node as Element)
    : node.parentElement;
}
