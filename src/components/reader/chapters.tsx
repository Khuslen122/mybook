"use client";

import { useMemo, useState } from "react";
import { ListTree } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { Para } from "@/lib/types";

type Chapter = { index: number; title: string };

/** Chapter list for books that have headings; renders nothing otherwise. */
export function ChaptersButton({ paragraphs }: { paragraphs: Para[] }) {
  const chapters = useMemo<Chapter[]>(
    () =>
      paragraphs.flatMap((p, index) =>
        p.t === "h" ? [{ index, title: p.c }] : [],
      ),
    [paragraphs],
  );
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(-1);

  if (chapters.length < 2) return null;

  const onOpenChange = (next: boolean) => {
    if (next) {
      // the chapter whose heading was last scrolled past
      let cur = -1;
      for (const c of chapters) {
        const el = document.getElementById(`ch-${c.index}`);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.35) {
          cur = c.index;
        }
      }
      setCurrent(cur);
    }
    setOpen(next);
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="icon"
            aria-label="Бүлгүүд"
            title="Бүлгүүд (C)"
            data-chapters-trigger
            className="rounded-full shadow-[0_4px_18px_rgba(0,0,0,0.1)] backdrop-blur"
          >
            <ListTree className="size-5" />
          </Button>
        }
      />
      <PopoverContent
        align="end"
        sideOffset={10}
        positionMethod="fixed"
        className="max-h-[min(70vh,calc(100svh-8.5rem))] w-72 overflow-y-auto overscroll-contain p-1.5"
      >
        <p className="px-2.5 pb-1 pt-1.5 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-(--reading-soft)">
          Бүлгүүд · {chapters.length}
        </p>
        <ol>
          {chapters.map((c, i) => (
            <li key={c.index}>
              <button
                onClick={() => {
                  setOpen(false);
                  document
                    .getElementById(`ch-${c.index}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className={cn(
                  "flex w-full items-baseline gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-(--reading-sel)",
                  c.index === current && "bg-(--reading-sel) font-medium",
                )}
              >
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-(--reading-gold)">
                  {i + 1}
                </span>
                <span className="line-clamp-2">{c.title}</span>
              </button>
            </li>
          ))}
        </ol>
      </PopoverContent>
    </Popover>
  );
}
