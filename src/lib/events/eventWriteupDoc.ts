import type { JSONContent } from "@tiptap/react";
import { parseEventBody, parseInline } from "@marketing/data/eventBodyFormat";
import type { EventDetailBlock, EventInlineSpan } from "@marketing/data/events";

/**
 * Converts an event write-up between the Markdown we store and the dashboard's
 * rich text editor. Loading goes through the public site's own parser, so the
 * editor shows what the event page will show.
 */

function spansToNodes(spans: EventInlineSpan[]): JSONContent[] {
  return spans.flatMap((span) => {
    const marks = [
      ...(span.href ? [{ type: "link", attrs: { href: span.href } }] : []),
      ...(span.bold ? [{ type: "bold" }] : []),
      ...(span.italic ? [{ type: "italic" }] : []),
    ];
    return span.text.split("\n").flatMap((text, i): JSONContent[] => [
      ...(i > 0 ? [{ type: "hardBreak" }] : []),
      ...(text ? [{ type: "text", text, ...(marks.length ? { marks } : {}) }] : []),
    ]);
  });
}

function inlineNodes(content: { text: string; spans?: EventInlineSpan[] }): JSONContent[] {
  // Without spans, a newline is only a soft wrap, which the site shows as a space.
  return spansToNodes(content.spans ?? [{ text: content.text.replace(/\n/g, " ") }]);
}

function blockToNode(block: EventDetailBlock): JSONContent {
  switch (block.kind) {
    case "heading":
      return {
        type: "heading",
        attrs: { level: block.size === "h6" ? 3 : 2 },
        content: inlineNodes(block),
      };
    case "list":
      return {
        type: block.ordered ? "orderedList" : "bulletList",
        ...(block.ordered ? { attrs: { start: block.start ?? 1 } } : {}),
        content: block.items.map((item) => ({
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content:
                typeof item === "string"
                  ? inlineNodes({ text: item })
                  : spansToNodes("spans" in item ? item.spans : [item]),
            },
          ],
        })),
      };
    case "image":
      return { type: "image", attrs: { src: block.src, alt: block.alt } };
    case "video":
      return {
        type: "paragraph",
        content: spansToNodes(parseInline(`https://www.youtube.com/watch?v=${block.youtubeId}`)),
      };
    default:
      return { type: "paragraph", content: inlineNodes(block) };
  }
}

export function writeupToDoc(markdown: string): JSONContent {
  const content = parseEventBody(markdown).map(blockToNode);
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

function encodeUrl(url: string): string {
  return url.trim().replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
}

const hrefOf = (node: JSONContent): string | undefined =>
  node.marks?.find((m) => m.type === "link")?.attrs?.href;

/** Markers have to hug the words, so spaces at the edges move outside them. */
function wrapWords(raw: string, wrap: (words: string) => string): string {
  const words = raw.trim();
  if (!words) return raw;
  const at = raw.indexOf(words);
  return raw.slice(0, at) + wrap(words) + raw.slice(at + words.length);
}

function textToMarkdown(node: JSONContent): string {
  const has = (type: string) => node.marks?.some((m) => m.type === type);
  const marker = `${has("bold") ? "**" : ""}${has("italic") ? "*" : ""}`;
  const escaped = hrefOf(node) ? /[\\*[\]]/g : /[\\*]/g;
  return wrapWords(node.text ?? "", (w) => marker + w.replace(escaped, "\\$&") + marker);
}

/** One link can span several differently formatted runs; write it as one link. */
function linkToMarkdown(runs: JSONContent[], href: string): string {
  const label = runs.map((r) => r.text ?? "").join("");
  // A pasted URL stays bare, so a YouTube link on its own line still embeds.
  if (label === href && runs.length === 1 && /^https?:\/\/[^\s<>()*\\]+[^\s<>()*\\.,;:!?\]'"]$/i.test(label)) {
    return label;
  }
  return wrapWords(runs.map(textToMarkdown).join(""), (w) => `[${w}](${encodeUrl(href)})`);
}

/** Text that only looks like a heading or list marker stays text. */
function escapeLineStart(line: string): string {
  return line.replace(/^(#{2,3}|-)(?=\s)/, "\\$1").replace(/^(\d{1,2})([.)])(?=\s)/, "$1\\$2");
}

function inlineToMarkdown(nodes: JSONContent[] | undefined, lineBreak: string): string {
  const inline = [...(nodes ?? [])];
  while (inline[0]?.type === "hardBreak") inline.shift();
  while (inline.at(-1)?.type === "hardBreak") inline.pop();

  let out = "";
  for (let i = 0; i < inline.length; i++) {
    const node = inline[i];
    const href = hrefOf(node);
    if (node.type === "hardBreak") out += lineBreak;
    else if (node.type === "text" && href) {
      const runs = [node];
      while (inline[i + 1]?.type === "text" && hrefOf(inline[i + 1]) === href) runs.push(inline[++i]);
      out += linkToMarkdown(runs, href);
    } else if (node.type === "text") out += textToMarkdown(node);
  }
  return out.trim();
}

function nodeToMarkdown(node: JSONContent): string {
  switch (node.type) {
    case "heading": {
      const text = inlineToMarkdown(node.content, " ");
      return text ? `${node.attrs?.level === 3 ? "###" : "##"} ${text}` : "";
    }
    case "bulletList":
    case "orderedList": {
      const start = Number(node.attrs?.start ?? 1);
      return (node.content ?? [])
        .map((item) => inlineToMarkdown(item.content?.flatMap((p) => p.content ?? []), " "))
        .filter(Boolean)
        .map((text, i) => `${node.type === "orderedList" ? `${start + i}.` : "-"} ${text}`)
        .join("\n");
    }
    case "image": {
      const alt = String(node.attrs?.alt ?? "").replace(/[[\]\n]/g, " ").trim();
      return node.attrs?.src ? `![${alt}](${encodeUrl(String(node.attrs.src))})` : "";
    }
    default:
      return inlineToMarkdown(node.content, "\\\n")
        .split("\n")
        .map((line) => escapeLineStart(line.trim()))
        .join("\n");
  }
}

export function docToWriteup(doc: JSONContent): string {
  return (doc.content ?? []).map(nodeToMarkdown).filter(Boolean).join("\n\n");
}
