"use client";

import { toast } from "sonner";
import { useReader } from "@/store/reader";
import type { Bookmark } from "@/lib/types";

/** Text of the first paragraph visible below the top of the viewport. */
function snippetAt(viewportY: number): string {
  const paras = document.querySelectorAll(
    "article.reading p, article.reading h2",
  );
  let el: Element | undefined;
  for (const p of paras) {
    if (p.getBoundingClientRect().bottom > viewportY) {
      el = p;
      break;
    }
  }
  const t = (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 48) + (t.length > 48 ? "…" : "") : "Хавчуурга";
}

/** Add a bookmark at the current scroll position (used by button + keyboard). */
export function addBookmarkHere(bookId: string) {
  const h = document.documentElement.scrollHeight - window.innerHeight;
  const y = window.scrollY;
  const p = h > 0 ? y / h : 0;
  const existing = useReader.getState().bookmarks[bookId] ?? [];
  if (existing.some((b) => Math.abs(b.y - y) < 40)) {
    toast("Энд аль хэдийн хавчуурга байна");
    return;
  }
  const bm: Bookmark = { id: Date.now(), y, p, label: snippetAt(120) };
  useReader.getState().addBookmark(bookId, bm);
  toast("Хавчуурга нэмэгдлээ");
}

export function jumpTo(p: number) {
  const h = document.documentElement.scrollHeight - window.innerHeight;
  window.scrollTo({ top: p * h, behavior: "smooth" });
  // once the smooth scroll settles, briefly flash the paragraph in view
  window.setTimeout(() => {
    const el = document
      .elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
      ?.closest("p");
    if (!el) return;
    el.classList.remove("bm-flash");
    void (el as HTMLElement).offsetWidth; // restart the animation if re-triggered
    el.classList.add("bm-flash");
    el.addEventListener("animationend", () => el.classList.remove("bm-flash"), {
      once: true,
    });
  }, 650);
}
