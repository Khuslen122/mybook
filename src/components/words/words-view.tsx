"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  BookMarked,
  GraduationCap,
  NotebookPen,
  Search,
  Trash2,
  Volume2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { speak } from "@/lib/speech";
import { useReader } from "@/store/reader";
import type { SavedWord } from "@/lib/types";
import { ThemeToggle } from "@/components/theme-toggle";
import { Flashcards } from "./flashcards";

type Sort = "new" | "az" | "learn";

const SORTS: { value: Sort; label: string }[] = [
  { value: "new", label: "Шинэ" },
  { value: "az", label: "A–Z" },
  { value: "learn", label: "Сурах" },
];

/** A word counts as learned after this many right answers in a row. */
export const LEARNED = 3;

export function WordsView() {
  const words = useReader((s) => s.words);
  const hydrated = useReader((s) => s.hydrated);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("new");
  const [book, setBook] = useState<string>("all");
  const [studying, setStudying] = useState(false);

  const all = useMemo(() => Object.values(words), [words]);
  const books = useMemo(
    () => [...new Map(all.map((w) => [w.bookId, w.bookTitle])).entries()],
    [all],
  );
  const learned = all.filter((w) => w.streak >= LEARNED).length;

  const visible = useMemo(() => {
    const f = q.trim().toLowerCase();
    const list = all.filter(
      (w) =>
        (book === "all" || w.bookId === book) &&
        (!f ||
          `${w.text} ${w.meaning} ${w.note ?? ""}`.toLowerCase().includes(f)),
    );
    switch (sort) {
      case "az":
        return list.sort((a, b) => a.text.localeCompare(b.text));
      case "learn":
        return list.sort(
          (a, b) =>
            a.streak - b.streak || (a.reviewedAt ?? 0) - (b.reviewedAt ?? 0),
        );
      default:
        return list.sort((a, b) => b.addedAt - a.addedAt);
    }
  }, [all, q, sort, book]);

  return (
    <main className="mx-auto max-w-[900px] px-6 pb-24 pt-10">
      <header className="mb-8 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-(--reading-soft) transition-colors hover:bg-(--reading-sel) hover:text-(--reading-fg)"
        >
          <ArrowLeft className="size-4" />
          Номын сан
        </Link>
        <ThemeToggle />
      </header>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="mb-8 flex flex-wrap items-end justify-between gap-5"
      >
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.22em] text-(--reading-soft)">
            Үгийн сан
          </p>
          <h1 className="font-serif text-5xl font-medium leading-none tracking-tight">
            Миний үгс
          </h1>
          {hydrated && all.length > 0 && (
            <p className="mt-3 text-sm text-(--reading-soft)">
              {all.length} үг · {learned} сурсан
            </p>
          )}
        </div>
        {hydrated && all.length > 0 && (
          <button
            onClick={() => setStudying(true)}
            className="flex items-center gap-2 rounded-full bg-(--reading-gold) px-5 py-2.5 text-sm font-semibold text-(--reading-bg) shadow-[0_8px_20px_-8px_var(--reading-gold)] transition-transform hover:-translate-y-0.5"
          >
            <GraduationCap className="size-4.5" />
            Давтах
          </button>
        )}
      </motion.div>

      {hydrated && all.length > 0 && (
        <div className="mb-6 h-1.5 overflow-hidden rounded-full bg-(--reading-rule)">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${(learned / all.length) * 100}%` }}
            transition={{ duration: 0.8, ease: "easeOut" }}
            className="h-full rounded-full bg-(--reading-gold)"
          />
        </div>
      )}

      {!hydrated ? null : all.length === 0 ? (
        <EmptyWords />
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-(--reading-soft)" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                type="search"
                placeholder="Үг эсвэл утгаар хайх…"
                className="w-full rounded-xl border border-(--reading-rule) bg-(--reading-elev) py-2.5 pl-10 pr-4 text-sm outline-none transition-colors placeholder:text-(--reading-soft) focus:border-(--reading-gold)"
              />
            </div>
            {books.length > 1 && (
              <select
                value={book}
                onChange={(e) => setBook(e.target.value)}
                aria-label="Номоор шүүх"
                className="rounded-xl border border-(--reading-rule) bg-(--reading-elev) px-3 py-2.5 text-sm outline-none focus:border-(--reading-gold)"
              >
                <option value="all">Бүх ном</option>
                {books.map(([id, title]) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              </select>
            )}
            <div className="flex gap-1 rounded-xl border border-(--reading-rule) bg-(--reading-elev) p-1">
              {SORTS.map((s) => (
                <button
                  key={s.value}
                  onClick={() => setSort(s.value)}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                    sort === s.value
                      ? "bg-(--reading-sel) text-(--reading-fg) shadow-sm"
                      : "text-(--reading-soft) hover:text-(--reading-fg)",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <motion.ul layout className="grid gap-3 sm:grid-cols-2">
            <AnimatePresence mode="popLayout">
              {visible.map((w) => (
                <WordCard key={w.key} word={w} />
              ))}
            </AnimatePresence>
          </motion.ul>
          {visible.length === 0 && (
            <p className="py-12 text-center text-(--reading-soft)">
              “{q}” гэсэн үг олдсонгүй.
            </p>
          )}
        </>
      )}

      <AnimatePresence>
        {studying && (
          <Flashcards words={all} onClose={() => setStudying(false)} />
        )}
      </AnimatePresence>
    </main>
  );
}

function WordCard({ word: w }: { word: SavedWord }) {
  const removeWord = useReader((s) => s.removeWord);
  const editWord = useReader((s) => s.editWord);
  const [editing, setEditing] = useState(false);
  const learned = w.streak >= LEARNED;

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.2 }}
      className="group flex flex-col rounded-2xl border border-(--reading-rule) bg-(--reading-elev) p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-serif text-xl font-medium leading-tight">
            {w.text}
          </p>
          {(w.phonetic || w.pos?.length) && (
            <p className="mt-0.5 truncate text-xs text-(--reading-soft)">
              {[w.phonetic, ...(w.pos ?? [])].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-0.5">
          <button
            onClick={() => speak(w.text)}
            aria-label="Сонсох"
            title="Сонсох"
            className="rounded-full p-1.5 text-(--reading-soft) transition-colors hover:bg-(--reading-sel) hover:text-(--reading-fg)"
          >
            <Volume2 className="size-4" />
          </button>
          <button
            onClick={() => setEditing((v) => !v)}
            aria-label="Тэмдэглэл бичих"
            title="Тэмдэглэл бичих"
            aria-pressed={editing}
            className={cn(
              "rounded-full p-1.5 transition-colors hover:bg-(--reading-sel) hover:text-(--reading-fg)",
              editing || w.note ? "text-(--reading-gold)" : "text-(--reading-soft)",
            )}
          >
            <NotebookPen className="size-4" />
          </button>
          <button
            onClick={() => removeWord(w.key)}
            aria-label="Устгах"
            title="Устгах"
            className="rounded-full p-1.5 text-(--reading-soft) opacity-0 transition-[color,opacity] hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>

      <p className="mt-2 text-[0.95rem] font-medium">{w.meaning}</p>
      {w.sentence && (
        <p className="mt-2 line-clamp-2 font-serif text-[0.85rem] italic leading-relaxed text-(--reading-soft)">
          “{w.sentence}”
        </p>
      )}
      {editing ? (
        <textarea
          autoFocus
          value={w.note ?? ""}
          onChange={(e) => editWord(w.key, { note: e.target.value })}
          onBlur={() => setEditing(false)}
          rows={3}
          placeholder="Өөрийн тэмдэглэл…"
          aria-label="Тэмдэглэл"
          className="mt-3 w-full resize-none rounded-xl border border-(--reading-rule) bg-(--reading-bg) px-3 py-2 text-sm leading-relaxed outline-none focus:border-(--reading-gold)"
        />
      ) : (
        w.note && (
          <button
            onClick={() => setEditing(true)}
            className="mt-3 flex gap-2 rounded-xl bg-(--reading-sel) px-3 py-2 text-left text-sm leading-relaxed"
          >
            <NotebookPen className="mt-0.5 size-3.5 shrink-0 text-(--reading-gold)" />
            <span className="whitespace-pre-line">{w.note}</span>
          </button>
        )
      )}

      <div className="mt-auto flex items-center justify-between pt-3 text-[0.7rem] text-(--reading-soft)">
        <Link
          href={`/read/${w.bookId}`}
          className="truncate hover:text-(--reading-fg) hover:underline"
        >
          {w.bookTitle}
        </Link>
        <span
          className="flex shrink-0 items-center gap-1"
          title={learned ? "Сурсан" : `${w.streak}/${LEARNED} зөв`}
        >
          {learned ? (
            <span className="rounded-full bg-(--reading-sel) px-2 py-0.5 font-semibold text-(--reading-gold)">
              Сурсан ✓
            </span>
          ) : (
            Array.from({ length: LEARNED }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "size-1.5 rounded-full",
                  i < w.streak ? "bg-(--reading-gold)" : "bg-(--reading-rule)",
                )}
              />
            ))
          )}
        </span>
      </div>
    </motion.li>
  );
}

function EmptyWords() {
  return (
    <div className="rounded-3xl border border-dashed border-(--reading-rule) px-6 py-16 text-center">
      <BookMarked className="mx-auto mb-4 size-9 text-(--reading-gold)" />
      <h2 className="mb-2 font-serif text-2xl">Одоохондоо үг алга</h2>
      <p className="mx-auto max-w-sm text-sm leading-relaxed text-(--reading-soft)">
        Ном уншиж байхдаа мэдэхгүй үгээ сонгоод орчуулаад, ★ товч дарж
        хадгалаарай. Тэгвэл энд цугларч, флаш картаар давтах боломжтой болно.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-(--reading-rule) px-4 py-2 text-sm font-medium transition-colors hover:border-(--reading-gold) hover:text-(--reading-gold)"
      >
        Ном унших
      </Link>
    </div>
  );
}
