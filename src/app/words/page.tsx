import type { Metadata } from "next";
import { WordsView } from "@/components/words/words-view";

export const metadata: Metadata = {
  title: "Миний үгс — Bookshelf",
};

export default function WordsPage() {
  return <WordsView />;
}
