import type { EventDetailBlock, EventDetailListItem, EventInlineSpan } from "./events";

/**
 * Turns an event write-up from the dashboard into detail-page blocks.
 *
 * The dashboard's rich text editor writes this Markdown (see
 * src/lib/events/eventWriteupDoc.ts), one item per line:
 *   ## Heading            → section heading (### for a smaller one)
 *   - item / 1. item      → bullet or numbered list (consecutive lines join)
 *   ![alt text](url)      → image
 *   https://youtu.be/…    → embedded YouTube video
 * Anything else is a paragraph; a blank line starts a new one, and a line
 * ending in a backslash is a line break inside the paragraph.
 *
 * Inside any line: **bold**, *italic*, [text](https://…) and bare https:// links.
 * A backslash before punctuation keeps it literal.
 */

const HEADING = /^(#{2,3})\s+(.+)$/;
const BULLET = /^[-*]\s+(.+)$/;
const NUMBERED = /^(\d{1,2})[.)]\s+(.+)$/;
const IMAGE = /^!\[([^\]]*)\]\((\S+)\)$/;
const YOUTUBE =
  /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})\S*$/;

/** Spaces around the URL are a common typo when links are typed by hand, so allow them. */
const LINK =
  /^\[((?:\\.|[^\]\\])+)\][ \t]*\([ \t]*((?:https?:\/\/|mailto:|tel:|www\.|\/)[^\s)]+)[ \t]*\)/i;
const BARE_URL = /^https?:\/\/[^\s<>]+/i;
const ESCAPABLE = /[!-/:-@[-`{-~]/;

type Marks = Pick<EventInlineSpan, "bold" | "italic" | "href">;

/** Index of the closing marker, or -1. Skips escapes; the marker must hug the text. */
function findClose(text: string, marker: string, from: number): number {
  if (!text[from] || /\s/.test(text[from])) return -1;
  for (let i = from; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (i > from && text.startsWith(marker, i) && !/\s/.test(text[i - 1])) return i;
  }
  return -1;
}

export function parseInline(text: string, marks: Marks = {}): EventInlineSpan[] {
  const spans: EventInlineSpan[] = [];
  let plain = "";
  const flush = () => {
    if (plain) spans.push({ text: plain, ...marks });
    plain = "";
  };

  let i = 0;
  scan: while (i < text.length) {
    const rest = text.slice(i);

    if (text[i] === "\\" && ESCAPABLE.test(text[i + 1] ?? "")) {
      plain += text[i + 1];
      i += 2;
      continue;
    }

    if (text[i] === "*") {
      for (const marker of ["***", "**", "*"]) {
        if (!rest.startsWith(marker)) continue;
        const close = findClose(text, marker, i + marker.length);
        if (close < 0) continue;
        flush();
        spans.push(
          ...parseInline(text.slice(i + marker.length, close), {
            ...marks,
            ...(marker.length >= 2 ? { bold: true } : {}),
            ...(marker.length !== 2 ? { italic: true } : {}),
          }),
        );
        i = close + marker.length;
        continue scan;
      }
    }

    if (!marks.href) {
      const link = rest.match(LINK);
      if (link) {
        flush();
        const href = /^www\./i.test(link[2]) ? `https://${link[2]}` : link[2];
        spans.push(...parseInline(link[1], { ...marks, href }));
        i += link[0].length;
        continue;
      }

      const bare = rest.match(BARE_URL);
      if (bare) {
        const url = bare[0].replace(/[.,;:!?)\]*'"]+$/, "");
        flush();
        spans.push({ text: url, ...marks, href: url });
        i += url.length;
        continue;
      }
    }

    plain += text[i];
    i++;
  }
  flush();
  return spans;
}

/** `text` always holds the plain words; `spans` is only set when there is formatting. */
function inlineContent(source: string): { text: string; spans?: EventInlineSpan[] } {
  const spans = parseInline(source);
  const text = spans.map((s) => s.text).join("");
  const formatted = spans.some((s) => s.bold || s.italic || s.href);
  return formatted ? { text, spans } : { text };
}

function listItem(source: string): EventDetailListItem {
  const { text, spans } = inlineContent(source);
  if (!spans) return text;
  const [only] = spans;
  if (spans.length === 1 && only.href && !only.bold && !only.italic) {
    return { text: only.text, href: only.href };
  }
  return { text, spans };
}

/** True when the line ends in an unescaped backslash, i.e. a deliberate line break. */
function endsWithBreak(line: string): boolean {
  return (line.match(/\\+$/)?.[0].length ?? 0) % 2 === 1;
}

/** Joins paragraph lines: deliberate breaks become "\n" in spans, soft wraps a space. */
function paragraphBlock(lines: string[]): EventDetailBlock {
  if (!lines.some(endsWithBreak)) {
    const { text, spans } = inlineContent(lines.join("\n"));
    return spans
      ? { kind: "paragraph", text, spans: spans.map((s) => ({ ...s, text: s.text.replace(/\n/g, " ") })) }
      : { kind: "paragraph", text };
  }
  const spans: EventInlineSpan[] = [];
  lines.forEach((line, i) => {
    const hard = endsWithBreak(line);
    spans.push(...parseInline(hard ? line.slice(0, -1) : line));
    if (i < lines.length - 1) spans.push({ text: hard ? "\n" : " " });
  });
  return { kind: "paragraph", text: spans.map((s) => s.text).join(""), spans };
}

export function parseEventBody(body: string): EventDetailBlock[] {
  const blocks: EventDetailBlock[] = [];
  let paragraph: string[] = [];
  let list: Extract<EventDetailBlock, { kind: "list" }> | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push(paragraphBlock(paragraph));
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  const flush = () => {
    flushParagraph();
    flushList();
  };

  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }

    const bullet = line.match(BULLET);
    const numbered = line.match(NUMBERED);
    if (bullet || numbered) {
      flushParagraph();
      if (list && Boolean(list.ordered) !== Boolean(numbered)) flushList();
      if (!list) {
        const start = numbered ? Number(numbered[1]) : 1;
        list = {
          kind: "list",
          items: [],
          ...(numbered ? { ordered: true } : {}),
          ...(start !== 1 ? { start } : {}),
        };
      }
      list.items.push(listItem((bullet ? bullet[1] : numbered![2]).trim()));
      continue;
    }

    const heading = line.match(HEADING);
    const image = line.match(IMAGE);
    const video = line.match(YOUTUBE);
    if (heading || image || video) {
      flush();
      if (heading) {
        blocks.push({
          kind: "heading",
          ...inlineContent(heading[2].trim()),
          size: heading[1].length === 3 ? "h6" : "h5",
        });
      } else if (image) {
        blocks.push({ kind: "image", src: image[2], alt: image[1].trim() });
      } else if (video) {
        blocks.push({ kind: "video", youtubeId: video[1], title: "Event video" });
      }
      continue;
    }

    flushList();
    paragraph.push(line);
  }
  flush();

  return blocks;
}
