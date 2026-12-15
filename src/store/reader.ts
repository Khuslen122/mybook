"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  Align,
  Bookmark,
  FontFamily,
  SavedWord,
  Theme,
} from "@/lib/types";

export type Settings = {
  theme: Theme;
  font: FontFamily;
  /** base reading font-size in rem */
  size: number;
  /** line-height multiplier */
  leading: number;
  /** space between paragraphs, in em */
  paraGap: number;
  /** column max-width, a CSS length */
  measure: string;
  align: Align;
  /** underline saved vocabulary in the book text */
  highlightWords: boolean;
  /** fade the reader buttons out while reading */
  autoHide: boolean;
};

type ReaderState = {
  settings: Settings;
  progress: Record<string, number>;
  bookmarks: Record<string, Bookmark[]>;
  /** when each book was last scrolled, ms since epoch */
  lastRead: Record<string, number>;
  /** saved vocabulary, keyed by SavedWord.key */
  words: Record<string, SavedWord>;
  hydrated: boolean;

  setSettings: (patch: Partial<Settings>) => void;
  resetSettings: () => void;
  cycleTheme: () => void;
  setProgress: (bookId: string, p: number) => void;
  addBookmark: (bookId: string, bm: Bookmark) => void;
  removeBookmark: (bookId: string, id: number) => void;
  saveWord: (w: Omit<SavedWord, "key" | "addedAt" | "streak">) => void;
  removeWord: (key: string) => void;
  /** change a saved word's meaning or note */
  editWord: (key: string, patch: Partial<Pick<SavedWord, "meaning" | "note">>) => void;
  reviewWord: (key: string, knew: boolean) => void;
  setHydrated: () => void;
};

export const DEFAULT_SETTINGS: Settings = {
  theme: "light",
  font: "serif",
  size: 1.28,
  leading: 1.8,
  paraGap: 1.35,
  measure: "40rem",
  align: "left",
  highlightWords: true,
  autoHide: true,
};

export const THEME_ORDER: Theme[] = [
  "light",
  "sepia",
  "gray",
  "dark",
  "night",
  "forest",
];

/** Themes that use a dark background (toggles the shadcn `.dark` class). */
export const DARK_THEMES: Theme[] = ["dark", "night", "forest"];

/** Normalised key for a saved word: trimmed, lower-case, single-spaced. */
export function wordKey(text: string) {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export const useReader = create<ReaderState>()(
  persist(
    (set, get) => ({
      settings: { ...DEFAULT_SETTINGS },
      progress: {},
      bookmarks: {},
      lastRead: {},
      words: {},
      hydrated: false,

      setSettings: (patch) =>
        set((s) => ({ settings: { ...s.settings, ...patch } })),

      resetSettings: () => set({ settings: { ...DEFAULT_SETTINGS } }),

      cycleTheme: () => {
        const cur = get().settings.theme;
        const next =
          THEME_ORDER[(THEME_ORDER.indexOf(cur) + 1) % THEME_ORDER.length];
        set((s) => ({ settings: { ...s.settings, theme: next } }));
      },

      setProgress: (bookId, p) =>
        set((s) => ({
          progress: { ...s.progress, [bookId]: p },
          lastRead: { ...s.lastRead, [bookId]: Date.now() },
        })),

      addBookmark: (bookId, bm) =>
        set((s) => ({
          bookmarks: {
            ...s.bookmarks,
            [bookId]: [...(s.bookmarks[bookId] ?? []), bm],
          },
        })),

      removeBookmark: (bookId, id) =>
        set((s) => ({
          bookmarks: {
            ...s.bookmarks,
            [bookId]: (s.bookmarks[bookId] ?? []).filter((b) => b.id !== id),
          },
        })),

      saveWord: (w) => {
        const key = wordKey(w.text);
        set((s) => ({
          words: {
            ...s.words,
            [key]: {
              ...w,
              note: w.note ?? s.words[key]?.note,
              key,
              addedAt: s.words[key]?.addedAt ?? Date.now(),
              streak: s.words[key]?.streak ?? 0,
            },
          },
        }));
      },

      editWord: (key, patch) =>
        set((s) =>
          s.words[key]
            ? { words: { ...s.words, [key]: { ...s.words[key], ...patch } } }
            : {},
        ),

      removeWord: (key) =>
        set((s) => {
          const words = { ...s.words };
          delete words[key];
          return { words };
        }),

      reviewWord: (key, knew) =>
        set((s) => {
          const w = s.words[key];
          if (!w) return {};
          return {
            words: {
              ...s.words,
              [key]: {
                ...w,
                streak: knew ? w.streak + 1 : 0,
                reviewedAt: Date.now(),
              },
            },
          };
        }),

      setHydrated: () => set({ hydrated: true }),
    }),
    {
      name: "nw-reader",
      // keep defaults for settings added after the user's data was saved
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ReaderState>;
        return {
          ...current,
          ...p,
          settings: { ...current.settings, ...p.settings },
        };
      },
      onRehydrateStorage: () => (state) => state?.setHydrated(),
    },
  ),
);
