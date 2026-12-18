import type { EventDetailBlock, EventDetailListItem } from "./events";

/**
 * Turns an event write-up from the dashboard into detail-page blocks.
 *
 * Supported formatting, one item per line:
 *   ## Heading            → section heading (### for a smaller one)
 *   - item                → bullet list (consecutive lines join one list)
 *   - [text](https://…)   → bullet that is a link
 *   ![alt text](url)      → image
 *   https://youtu.be/…    → embedded YouTube video
 * Anything else is a paragraph; a blank line starts a new one. Write-ups with
 * no markers come out exactly as before: one paragraph per blank-line chunk.
 */

const HEADING = /^(#{2,3})\s+(.+)$/;
const BULLET = /^[-*]\s+(.+)$/;
const LINK_ONLY = /^\[([^\]]+)\]\((\S+)\)$/;
const IMAGE = /^!\[([^\]]*)\]\((\S+)\)$/;
const YOUTUBE =
  /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})\S*$/;

function listItem(text: string): EventDetailListItem {
  const link = text.match(LINK_ONLY);
  return link ? { text: link[1].trim(), href: link[2] } : text;
}

export function parseEventBody(body: string): EventDetailBlock[] {
  const blocks: EventDetailBlock[] = [];
  let paragraph: string[] = [];
  let list: EventDetailListItem[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list && list.length > 0) blocks.push({ kind: "list", items: list });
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
    if (bullet) {
      flushParagraph();
      (list ??= []).push(listItem(bullet[1].trim()));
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
          text: heading[2].trim(),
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
