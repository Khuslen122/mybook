"use client";

import { useState, type ReactNode } from "react";
import {
  AlignJustify,
  AlignLeft,
  Bookmark as BookmarkIcon,
  BookmarkPlus,
  Check,
  Eye,
  Highlighter,
  Minus,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Slider } from "@/components/ui/slider";
import { DEFAULT_SETTINGS, useReader } from "@/store/reader";
import { setThemeAnimated } from "@/lib/theme-transition";
import { addBookmarkHere, jumpTo } from "./use-bookmarks";
import type { Align, Bookmark, FontFamily, Theme } from "@/lib/types";

// Stable reference so the selector doesn't return a fresh [] every render
// (which would trip Zustand's "getSnapshot should be cached" infinite loop).
const NO_BOOKMARKS: Bookmark[] = [];

type Tab = "text" | "page" | "marks";

const TABS: { value: Tab; label: string }[] = [
  { value: "text", label: "Текст" },
  { value: "page", label: "Хуудас" },
  { value: "marks", label: "Хавчуурга" },
];

const THEMES: { value: Theme; label: string; bg: string; fg: string }[] = [
  { value: "light", label: "Цагаан", bg: "#faf8f3", fg: "#2b2926" },
  { value: "sepia", label: "Шар", bg: "#f4ecd8", fg: "#4a3f30" },
  { value: "gray", label: "Саарал", bg: "#ececed", fg: "#2a2d31" },
  { value: "dark", label: "Бараан", bg: "#1d1c19", fg: "#d8d2c6" },
  { value: "night", label: "Шөнө", bg: "#161d2c", fg: "#cdd6e4" },
  { value: "forest", label: "Ой", bg: "#161d14", fg: "#cfd6c5" },
];

const FONTS: { value: FontFamily; label: string; className: string }[] = [
  { value: "serif", label: "Serif", className: "font-serif" },
  { value: "sans", label: "Sans", className: "font-sans" },
  { value: "mono", label: "Mono", className: "font-mono" },
];

const SIZE_MIN = 0.95;
const SIZE_MAX = 1.8;
const SIZE_STEP = 0.07;

const SHORTCUTS: { keys: string[]; desc: string }[] = [
  { keys: ["D"], desc: "Сонгосныг орчуулах" },
  { keys: ["S"], desc: "Сонгосныг сонсох" },
  { keys: ["B"], desc: "Хавчуурга нэмэх" },
  { keys: ["C"], desc: "Бүлгүүд" },
  { keys: ["T"], desc: "Өнгө солих" },
  { keys: ["+", "−"], desc: "Үсгийн хэмжээ" },
  { keys: ["J", "K"], desc: "Доош / дээш" },
  { keys: ["Space"], desc: "Дараагийн хуудас" },
  { keys: ["G", "⇧G"], desc: "Эхлэл / төгсгөл" },
];

export function SettingsPanel({ bookId }: { bookId: string }) {
  const [tab, setTab] = useState<Tab>("text");
  const settings = useReader((s) => s.settings);
  const resetSettings = useReader((s) => s.resetSettings);
  const bookmarkCount = useReader(
    (s) => (s.bookmarks[bookId] ?? NO_BOOKMARKS).length,
  );

  const isDefault = (
    Object.keys(DEFAULT_SETTINGS) as (keyof typeof DEFAULT_SETTINGS)[]
  ).every((k) => k === "theme" || settings[k] === DEFAULT_SETTINGS[k]);

  return (
    <div className="w-[19.5rem]">
      <div className="mb-3 flex gap-1 rounded-xl bg-(--reading-bg) p-1">
        {TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => setTab(t.value)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-[0.8rem] font-medium transition-colors",
              tab === t.value
                ? "bg-(--reading-elev) text-(--reading-gold) shadow-sm ring-1 ring-(--reading-rule)"
                : "text-(--reading-soft) hover:text-(--reading-fg)",
            )}
          >
            {t.label}
            {t.value === "marks" && bookmarkCount > 0 && (
              <span className="rounded-full bg-(--reading-sel) px-1.5 text-[0.65rem] leading-4 text-(--reading-gold)">
                {bookmarkCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="space-y-4 px-0.5">
        {tab === "text" && <TextTab />}
        {tab === "page" && <PageTab />}
        {tab === "marks" && <MarksTab bookId={bookId} />}
      </div>

      {tab !== "marks" && (
        <button
          onClick={resetSettings}
          disabled={isDefault}
          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg border-t border-(--reading-rule) pt-3 text-[0.74rem] font-medium text-(--reading-soft) transition-colors hover:text-(--reading-fg) disabled:opacity-40 disabled:hover:text-(--reading-soft)"
        >
          <RotateCcw className="size-3.5" />
          Анхны тохиргоонд буцаах
        </button>
      )}
    </div>
  );
}

function TextTab() {
  const settings = useReader((s) => s.settings);
  const setSettings = useReader((s) => s.setSettings);
  const sizePct = Math.round((settings.size / DEFAULT_SETTINGS.size) * 100);
  const setSize = (size: number) =>
    setSettings({
      size:
        Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, size)) * 100) / 100,
    });

  return (
    <>
      {/* live preview of the current choices */}
      <div className="rounded-xl border border-(--reading-rule) bg-(--reading-bg) px-4 py-3.5">
        <p
          className="line-clamp-3 text-(--reading-fg)"
          style={{
            fontFamily: "var(--reading-font)",
            fontSize: `${Math.min(settings.size, 1.45)}rem`,
            lineHeight: settings.leading,
          }}
        >
          I was 37 then, strapped in my seat as the huge 747 plunged through
          dense cloud cover.
        </p>
      </div>

      <Group label="Өнгө">
        <div className="grid grid-cols-3 gap-2">
          {THEMES.map((t) => {
            const active = settings.theme === t.value;
            return (
              <button
                key={t.value}
                onClick={() => setThemeAnimated(t.value)}
                aria-label={t.label}
                aria-pressed={active}
                className="group flex flex-col items-center gap-1"
              >
                <span
                  style={{ background: t.bg, color: t.fg }}
                  className={cn(
                    "relative flex h-11 w-full items-center justify-center rounded-xl font-serif text-lg ring-1 transition-all group-hover:-translate-y-0.5",
                    active
                      ? "ring-2 ring-(--reading-gold)"
                      : "ring-(--reading-rule)",
                  )}
                >
                  Aa
                  {active && (
                    <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-(--reading-gold) text-(--reading-bg)">
                      <Check className="size-2.5" strokeWidth={3} />
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    "text-[0.68rem] font-medium",
                    active ? "text-(--reading-gold)" : "text-(--reading-soft)",
                  )}
                >
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </Group>

      <Group label="Фонт">
        <Segmented<FontFamily>
          value={settings.font}
          onChange={(font) => setSettings({ font })}
          options={FONTS.map((f) => ({
            value: f.value,
            label: (
              <span className={cn(f.className, "text-[0.9rem]")}>
                {f.label}
              </span>
            ),
          }))}
        />
      </Group>

      <Group label="Үсгийн хэмжээ" value={`${sizePct}%`}>
        <div className="flex items-center gap-2.5">
          <StepButton
            label="Жижигрүүлэх"
            onClick={() => setSize(settings.size - SIZE_STEP)}
            disabled={settings.size <= SIZE_MIN}
          >
            <Minus className="size-3.5" />
          </StepButton>
          <Slider
            className="flex-1"
            value={[settings.size]}
            min={SIZE_MIN}
            max={SIZE_MAX}
            step={0.01}
            onValueChange={(v) => setSize(Array.isArray(v) ? v[0] : v)}
          />
          <StepButton
            label="Томруулах"
            onClick={() => setSize(settings.size + SIZE_STEP)}
            disabled={settings.size >= SIZE_MAX}
          >
            <Plus className="size-3.5" />
          </StepButton>
        </div>
      </Group>
    </>
  );
}

function PageTab() {
  const settings = useReader((s) => s.settings);
  const setSettings = useReader((s) => s.setSettings);

  return (
    <>
      <Group label="Мөр хоорондын зай">
        <Segmented<string>
          value={String(settings.leading)}
          onChange={(v) => setSettings({ leading: parseFloat(v) })}
          options={[
            { value: "1.55", label: <Lines gap={2} /> },
            { value: "1.8", label: <Lines gap={3} /> },
            { value: "2.1", label: <Lines gap={4} /> },
          ]}
        />
      </Group>

      <Group label="Догол мөр хоорондын зай">
        <Segmented<string>
          value={String(settings.paraGap)}
          onChange={(v) => setSettings({ paraGap: parseFloat(v) })}
          options={[
            { value: "0.8", label: "Бага" },
            { value: "1.35", label: "Дунд" },
            { value: "2", label: "Их" },
          ]}
        />
      </Group>

      <Group label="Хуудасны өргөн">
        <Segmented<string>
          value={settings.measure}
          onChange={(measure) => setSettings({ measure })}
          options={[
            { value: "32rem", label: <Width w={10} /> },
            { value: "40rem", label: <Width w={15} /> },
            { value: "52rem", label: <Width w={20} /> },
          ]}
        />
      </Group>

      <Group label="Зэрэгцүүлэлт">
        <Segmented<Align>
          value={settings.align}
          onChange={(align) => setSettings({ align })}
          options={[
            {
              value: "left",
              label: (
                <span className="flex items-center gap-1.5">
                  <AlignLeft className="size-3.5" /> Зүүн
                </span>
              ),
            },
            {
              value: "justify",
              label: (
                <span className="flex items-center gap-1.5">
                  <AlignJustify className="size-3.5" /> Тэгш
                </span>
              ),
            },
          ]}
        />
      </Group>

      <div className="space-y-1 rounded-xl border border-(--reading-rule) p-1">
        <Toggle
          icon={Highlighter}
          label="Хадгалсан үгсийг тодруулах"
          checked={settings.highlightWords}
          onChange={(highlightWords) => setSettings({ highlightWords })}
        />
        <Toggle
          icon={Eye}
          label="Уншиж байхад товчлуурыг нуух"
          checked={settings.autoHide}
          onChange={(autoHide) => setSettings({ autoHide })}
        />
      </div>
    </>
  );
}

function MarksTab({ bookId }: { bookId: string }) {
  const bookmarks = useReader((s) => s.bookmarks[bookId] ?? NO_BOOKMARKS);
  const removeBookmark = useReader((s) => s.removeBookmark);

  return (
    <>
      <button
        onClick={() => addBookmarkHere(bookId)}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-(--reading-rule) py-2.5 text-sm font-medium text-(--reading-soft) transition-colors hover:border-(--reading-gold) hover:text-(--reading-gold)"
      >
        <BookmarkPlus className="size-4" />
        Энд хавчуурга нэмэх
        <Kbd>B</Kbd>
      </button>

      {bookmarks.length === 0 ? (
        <p className="py-2 text-center text-[0.78rem] text-(--reading-soft)">
          Хавчуурга алга байна
        </p>
      ) : (
        <ul className="-mx-1 max-h-56 space-y-0.5 overflow-y-auto">
          {[...bookmarks]
            .sort((a, b) => a.p - b.p)
            .map((bm) => (
              <li key={bm.id} className="group flex items-center">
                <button
                  onClick={() => jumpTo(bm.p)}
                  className="flex min-w-0 flex-1 items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-(--reading-sel)"
                >
                  <BookmarkIcon className="mt-0.5 size-3.5 shrink-0 fill-current text-(--reading-gold)" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[0.8rem] leading-snug text-(--reading-fg)">
                      {bm.label}
                    </span>
                    <span className="mt-0.5 block text-[0.68rem] text-(--reading-soft)">
                      {Math.round(bm.p * 100)}% · {fmtDate(bm.id)}
                    </span>
                  </span>
                </button>
                <button
                  onClick={() => removeBookmark(bookId, bm.id)}
                  aria-label="Хавчуурга устгах"
                  className="rounded-full p-1.5 text-(--reading-soft) opacity-0 transition-[color,opacity] hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
        </ul>
      )}

      <div className="border-t border-(--reading-rule) pt-3">
        <span className="mb-2 block text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-(--reading-soft)">
          Товчлол
        </span>
        <dl className="grid grid-cols-1 gap-y-1.5">
          {SHORTCUTS.map((s) => (
            <div
              key={s.desc}
              className="flex items-center justify-between gap-2"
            >
              <dt className="text-[0.76rem] text-(--reading-soft)">{s.desc}</dt>
              <dd className="flex gap-1">
                {s.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}

/* ---------- small building blocks ---------- */

function Group({
  label,
  value,
  children,
}: {
  label: string;
  value?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-(--reading-soft)">
          {label}
        </span>
        {value && (
          <span className="text-[0.72rem] font-semibold tabular-nums text-(--reading-gold)">
            {value}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
}) {
  return (
    <div className="flex gap-1 rounded-xl bg-(--reading-bg) p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            "flex h-8 flex-1 items-center justify-center rounded-lg px-2 text-[0.8rem] font-medium transition-colors",
            value === o.value
              ? "bg-(--reading-elev) text-(--reading-gold) shadow-sm ring-1 ring-(--reading-rule)"
              : "text-(--reading-soft) hover:text-(--reading-fg)",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function StepButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex size-7 shrink-0 items-center justify-center rounded-full border border-(--reading-rule) text-(--reading-fg) transition-colors hover:border-(--reading-gold) hover:text-(--reading-gold) disabled:opacity-35 disabled:hover:border-(--reading-rule) disabled:hover:text-(--reading-fg)"
    >
      {children}
    </button>
  );
}

function Toggle({
  icon: Icon,
  label,
  checked,
  onChange,
}: {
  icon: typeof Eye;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-(--reading-bg)"
    >
      <Icon className="size-4 shrink-0 text-(--reading-soft)" />
      <span className="flex-1 text-[0.8rem]">{label}</span>
      <span
        className={cn(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors",
          checked ? "bg-(--reading-gold)" : "bg-(--reading-rule)",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-[left]",
            checked ? "left-[1.125rem]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-(--reading-rule) bg-(--reading-bg) px-1.5 py-0.5 font-mono text-[0.64rem] font-medium leading-none text-(--reading-fg)">
      {children}
    </kbd>
  );
}

/** Three short lines with the given gap (px), picturing line spacing. */
function Lines({ gap }: { gap: number }) {
  return (
    <span className="flex flex-col" style={{ gap }} aria-hidden>
      {[16, 16, 11].map((w, i) => (
        <span
          key={i}
          className="h-[1.5px] rounded-full bg-current"
          style={{ width: w }}
        />
      ))}
    </span>
  );
}

/** A bar picturing the page width. */
function Width({ w }: { w: number }) {
  return (
    <span className="flex items-center gap-[3px]" aria-hidden>
      <span className="h-3 w-[1.5px] rounded-full bg-current opacity-50" />
      <span
        className="h-[1.5px] rounded-full bg-current"
        style={{ width: w }}
      />
      <span className="h-3 w-[1.5px] rounded-full bg-current opacity-50" />
    </span>
  );
}

function fmtDate(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}
