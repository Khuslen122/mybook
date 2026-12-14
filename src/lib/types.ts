export type Para = {
  /** block type: heading, normal, centered, or hanging-indent */
  t: "h" | "p" | "center" | "hang";
  /** text content */
  c: string;
};

export type BookContent = {
  id: string;
  title: string;
  author: string;
  cover: string;
  year: number;
  /** full publication date as ISO yyyy-MM-dd, when known */
  published?: string;
  paragraphs: Para[];
};

export type BookMeta = {
  id: string;
  title: string;
  author: string;
  cover: string;
  year: number;
  /** total word count, used for reading-time estimates */
  words: number;
};

export type Theme =
  | "light"
  | "sepia"
  | "gray"
  | "dark"
  | "night"
  | "forest";
export type FontFamily = "serif" | "sans" | "mono";
export type Align = "left" | "justify";

export type Bookmark = {
  id: number;
  /** scroll offset in px */
  y: number;
  /** progress fraction 0..1 */
  p: number;
  /** short text snippet for the label */
  label: string;
};

/** A word or phrase the reader saved from the translate panel. */
export type SavedWord = {
  /** lower-cased text; also the key in the store */
  key: string;
  /** the text as it appeared in the book */
  text: string;
  /** short Mongolian meaning */
  meaning: string;
  phonetic?: string;
  /** parts of speech, in Mongolian */
  pos?: string[];
  /** the sentence it was found in, and its translation */
  sentence?: string;
  sentenceMn?: string;
  bookId: string;
  bookTitle: string;
  addedAt: number;
  /** flashcard review: times answered right in a row, and when last seen */
  streak: number;
  reviewedAt?: number;
};

/** What /api/translate returns for the free (keyless) translator. */
export type Lookup =
  | {
      kind: "word";
      text: string;
      meaning: string;
      phonetic?: string;
      pos: string[];
      sentence?: string;
      sentenceMn?: string;
    }
  | { kind: "passage"; text: string; translation: string };
