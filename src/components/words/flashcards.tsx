"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, RotateCcw, Volume2, X } from "lucide-react";
import { speak } from "@/lib/speech";
import { useReader } from "@/store/reader";
import type { SavedWord } from "@/lib/types";

const SESSION = 15;

/** Words that most need review: fewest right answers, then least recent. */
function pickQueue(words: SavedWord[]) {
  return [...words]
    .sort(
      (a, b) =>
        a.streak - b.streak || (a.reviewedAt ?? 0) - (b.reviewedAt ?? 0),
    )
    .slice(0, SESSION);
}

export function Flashcards({
  words,
  onClose,
}: {
  words: SavedWord[];
  onClose: () => void;
}) {
  const reviewWord = useReader((s) => s.reviewWord);
  const [queue, setQueue] = useState(() => pickQueue(words));
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  const [right, setRight] = useState(0);

  const card = queue[i];
  const done = i >= queue.length;

  const answer = (knew: boolean) => {
    if (!card) return;
    reviewWord(card.key, knew);
    if (knew) setRight((n) => n + 1);
    setShown(false);
    setI((n) => n + 1);
  };

  const restart = () => {
    setQueue(pickQueue(Object.values(useReader.getState().words)));
    setI(0);
    setRight(0);
    setShown(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (done) return;
      else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!shown) setShown(true);
      } else if (shown && (e.key === "1" || e.key === "ArrowLeft")) {
        answer(false);
      } else if (shown && (e.key === "2" || e.key === "ArrowRight")) {
        answer(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] flex flex-col bg-(--reading-bg)/95 backdrop-blur-sm"
    >
      <div className="flex items-center justify-between px-6 py-5">
        <span className="text-sm font-medium tabular-nums text-(--reading-soft)">
          {Math.min(i + 1, queue.length)} / {queue.length}
        </span>
        <button
          onClick={onClose}
          aria-label="Хаах"
          className="rounded-full p-2 text-(--reading-soft) transition-colors hover:bg-(--reading-sel) hover:text-(--reading-fg)"
        >
          <X className="size-5" />
        </button>
      </div>
      <div className="mx-6 h-1 overflow-hidden rounded-full bg-(--reading-rule)">
        <div
          className="h-full rounded-full bg-(--reading-gold) transition-[width] duration-300"
          style={{ width: `${(i / queue.length) * 100}%` }}
        />
      </div>

      <div className="flex flex-1 items-center justify-center px-6">
        <AnimatePresence mode="wait">
          {done ? (
            <motion.div
              key="done"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-center"
            >
              <p className="mb-2 text-5xl">🎉</p>
              <h2 className="mb-2 font-serif text-3xl">Сайн байна!</h2>
              <p className="mb-8 text-(--reading-soft)">
                {queue.length} үгээс {right}-г нь мэдлээ.
              </p>
              <div className="flex justify-center gap-3">
                <button
                  onClick={restart}
                  className="flex items-center gap-2 rounded-full border border-(--reading-rule) px-5 py-2.5 text-sm font-medium transition-colors hover:border-(--reading-gold)"
                >
                  <RotateCcw className="size-4" />
                  Дахин давтах
                </button>
                <button
                  onClick={onClose}
                  className="rounded-full bg-(--reading-gold) px-5 py-2.5 text-sm font-semibold text-(--reading-bg)"
                >
                  Дуусгах
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key={card.key}
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -40 }}
              transition={{ duration: 0.2 }}
              className="w-full max-w-lg"
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => setShown(true)}
                className="relative min-h-80 cursor-pointer rounded-3xl border border-(--reading-rule) bg-(--reading-elev) p-8 text-center shadow-[0_24px_60px_-24px_rgba(0,0,0,0.35)]"
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    speak(card.text);
                  }}
                  aria-label="Сонсох"
                  className="absolute right-4 top-4 rounded-full p-2 text-(--reading-soft) transition-colors hover:bg-(--reading-sel) hover:text-(--reading-fg)"
                >
                  <Volume2 className="size-5" />
                </button>
                <p className="mt-6 font-serif text-5xl font-medium tracking-tight">
                  {card.text}
                </p>
                {card.phonetic && (
                  <p className="mt-2 font-mono text-sm text-(--reading-soft)">
                    {card.phonetic}
                  </p>
                )}
                {card.sentence && (
                  <p className="mx-auto mt-6 max-w-md font-serif text-[0.95rem] italic leading-relaxed text-(--reading-soft)">
                    “{card.sentence}”
                  </p>
                )}

                <AnimatePresence>
                  {shown ? (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-6 border-t border-(--reading-rule) pt-6"
                    >
                      <p className="text-2xl font-semibold">{card.meaning}</p>
                      {card.note && (
                        <p className="mx-auto mt-3 max-w-md whitespace-pre-line rounded-xl bg-(--reading-sel) px-3 py-2 text-sm">
                          {card.note}
                        </p>
                      )}
                      {card.sentenceMn && (
                        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-(--reading-soft)">
                          {card.sentenceMn}
                        </p>
                      )}
                    </motion.div>
                  ) : (
                    <p className="mt-8 text-sm text-(--reading-soft)">
                      Утгыг нь санаж байна уу? Дарж харна уу{" "}
                      <kbd className="rounded border border-(--reading-rule) px-1 font-mono text-xs">
                        Space
                      </kbd>
                    </p>
                  )}
                </AnimatePresence>
              </div>

              <div
                className={`mt-6 grid grid-cols-2 gap-3 transition-opacity ${shown ? "opacity-100" : "pointer-events-none opacity-0"}`}
              >
                <button
                  onClick={() => answer(false)}
                  className="flex items-center justify-center gap-2 rounded-2xl border border-(--reading-rule) bg-(--reading-elev) py-3.5 text-sm font-semibold transition-colors hover:border-red-400 hover:text-red-500"
                >
                  <RotateCcw className="size-4" />
                  Дахиад <span className="opacity-50">1</span>
                </button>
                <button
                  onClick={() => answer(true)}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-(--reading-gold) py-3.5 text-sm font-semibold text-(--reading-bg) transition-transform hover:-translate-y-0.5"
                >
                  <Check className="size-4" />
                  Мэдсэн <span className="opacity-60">2</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
