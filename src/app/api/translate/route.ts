import Anthropic from "@anthropic-ai/sdk";
import { QuotaError, freeTranslate } from "@/lib/free-translate";

// Looks up a word or passage the reader selected and returns a Mongolian
// explanation as plain text. Without ANTHROPIC_API_KEY it uses free,
// keyless services; with one, Claude explains it in context (streamed).

let client: Anthropic | undefined;

const MAX_TEXT = 1500;
const MAX_CONTEXT = 4000;

const SYSTEM = `You help a Mongolian reader who is reading an English novel and gets stuck on words or passages.
Always answer in Mongolian (Cyrillic script). Be brief and friendly; the reader wants to get back to the book quickly.

If the selection is a single word or short phrase, answer in this shape:
**<the word>** /<pronunciation in IPA>/ — <part of speech in Mongolian>
**Утга:** <the Mongolian meaning as it is used in this passage>
**Тайлбар:** <one or two sentences on why it means that here: tone, nuance, idiom, slang or cultural reference, if any>
**Бусад утга:** <other common meanings, short; leave this line out if there are none worth knowing>

If the selection is a sentence or longer passage, answer in this shape:
**Орчуулга:** <a natural Mongolian translation>
**Анхаарах үгс:** <a short list of the hard words or idioms in it, each as "word — Mongolian meaning">

Use the surrounding paragraph to pick the right sense. Do not add headings, greetings, or anything else.`;

export async function POST(req: Request) {
  let body: {
    text?: unknown;
    context?: unknown;
    title?: unknown;
    author?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const text =
    typeof body.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
  const context =
    typeof body.context === "string" ? body.context.slice(0, MAX_CONTEXT) : "";
  const title = typeof body.title === "string" ? body.title.slice(0, 200) : "";
  const author =
    typeof body.author === "string" ? body.author.slice(0, 200) : "";
  if (!text) return new Response("Nothing selected", { status: 400 });

  if (!process.env.ANTHROPIC_API_KEY) {
    try {
      // the dictionary site does not answer Vercel, so only translate here
      return Response.json(
        await freeTranslate(text, context, { dictionary: false }),
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (err) {
      console.error("free translate failed", err);
      return plain(
        err instanceof QuotaError
          ? "⚠️ Өнөөдрийн үнэгүй орчуулгын хязгаар дууслаа. Маргааш дахин оролдоно уу."
          : "⚠️ Орчуулгын сервертэй холбогдож чадсангүй. Дахин оролдоно уу.",
      );
    }
  }

  const prompt = [
    title && `Book: ${title}${author ? ` by ${author}` : ""}`,
    context && `Paragraph:\n<paragraph>\n${context}\n</paragraph>`,
    `Selected text:\n<selection>\n${text}\n</selection>`,
  ]
    .filter(Boolean)
    .join("\n\n");

  let stream;
  try {
    client ??= new Anthropic();
    stream = client.beta.messages.stream(
      {
        model: "claude-opus-5-5",
        max_tokens: 4000,
        // a quick dictionary lookup: keep latency low
        output_config: { effort: "low" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM,
        messages: [{ role: "user", content: prompt }],
      },
      { signal: req.signal },
    );
  } catch (err) {
    return new Response(errorMessage(err), { status: 500 });
  }

  const encoder = new TextEncoder();
  const out = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") {
          controller.enqueue(
            encoder.encode("\n\n(Энэ хэсгийг тайлбарлаж чадсангүй.)"),
          );
        }
      } catch (err) {
        if (!req.signal.aborted) {
          controller.enqueue(encoder.encode(`\n\n${errorMessage(err)}`));
        }
      } finally {
        controller.close();
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(out, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function plain(text: string) {
  return new Response(text, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return "⚠️ API түлхүүр буруу байна. .env.local файлд ANTHROPIC_API_KEY-г зөв оруулна уу.";
  }
  if (err instanceof Anthropic.RateLimitError) {
    return "⚠️ Хэт олон хүсэлт илгээлээ. Түр хүлээгээд дахин оролдоно уу.";
  }
  if (err instanceof Anthropic.APIError) {
    return `⚠️ Алдаа гарлаа (${err.status ?? "?"}). Дахин оролдоно уу.`;
  }
  if (
    err instanceof Error &&
    /api key|apiKey|authToken|credentials/i.test(err.message)
  ) {
    return "⚠️ ANTHROPIC_API_KEY тохируулаагүй байна. .env.local файлд нэмээд серверээ дахин асаана уу.";
  }
  return "⚠️ Холболтын алдаа гарлаа. Дахин оролдоно уу.";
}
