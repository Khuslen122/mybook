"use client";

import { useEffect, useMemo } from "react";
import { useReader, wordKey } from "@/store/reader";

/** Event the translate panel listens for to look something up. */
export const LOOKUP_EVENT = "reader:lookup";
export type LookupDetail = { text: string; context: string };

export function requestLookup(detail: LookupDetail) {
  window.dispatchEvent(new CustomEvent(LOOKUP_EVENT, { detail }));
}

/**
 * Underlines every saved word in the book text, using the CSS Custom
 * Highlight API so the (large, memoised) book DOM is never touched.
 * Clicking an underlined word opens its meaning in the translate panel.
 */
export function SavedHighlights() {
  const words = useReader((s) => s.words);
  const hydrated = useReader((s) => s.hydrated);
  const enabled = useReader((s) => s.settings.highlightWords);
  const texts = useMemo(
    () =>
      Object.values(words)
        .map((w) => w.text.trim())
        .filter(Boolean)
        .sort((a, b) => b.length - a.length),
    [words],
  );

  useEffect(() => {
    if (
      !hydrated ||
      !enabled ||
      typeof CSS === "undefined" ||
      !("highlights" in CSS)
    ) {
      return;
    }
    const article = document.querySelector("article.reading");
    if (!article) return;

    let ranges: Range[] = [];
    let cancelled = false;

    const build = () => {
      if (cancelled) return;
      ranges = [];
      if (texts.length) {
        const re = new RegExp(
          `(?<![\\p{L}'’])(${texts.map(escape).join("|")})(?![\\p{L}])`,
          "giu",
        );
        const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const s = n.nodeValue ?? "";
          for (const m of s.matchAll(re)) {
            const r = new Range();
            r.setStart(n, m.index);
            r.setEnd(n, m.index + m[0].length);
            ranges.push(r);
          }
        }
      }
      CSS.highlights.set("saved-word", new Highlight(...ranges));
    };

    const idle =
      window.requestIdleCallback ?? ((cb) => window.setTimeout(cb, 50));
    const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(build);

    const onClick = (e: MouseEvent) => {
      if (!ranges.length || window.getSelection()?.toString()) return;
      const pos = caretAt(e.clientX, e.clientY);
      if (!pos) return;
      const hit = ranges.find((r) => {
        try {
          return r.isPointInRange(pos.node, pos.offset);
        } catch {
          return false;
        }
      });
      if (!hit) return;
      const para = hit.startContainer.parentElement?.closest("p, h2");
      requestLookup({
        text: hit.toString(),
        context: para?.textContent ?? "",
      });
    };
    article.addEventListener("click", onClick as EventListener);

    return () => {
      cancelled = true;
      cancelIdle(handle);
      article.removeEventListener("click", onClick as EventListener);
      CSS.highlights.delete("saved-word");
    };
  }, [texts, hydrated, enabled]);

  return <style>{HIGHLIGHT_CSS}</style>;
}

// Injected at runtime rather than put in globals.css, whose build-time CSS
// parser doesn't know ::highlight() and silently drops the rule.
const HIGHLIGHT_CSS = `::highlight(saved-word) {
  background-color: color-mix(in srgb, var(--reading-gold) 16%, transparent);
  text-decoration: underline dotted var(--reading-gold);
  text-decoration-thickness: 2px;
  text-underline-offset: 0.22em;
}`;

function escape(s: string) {
  return wordKey(s)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/ /g, "\\s+");
}

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  if ("caretPositionFromPoint" in document) {
    const p = document.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = (document as Document).caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}
