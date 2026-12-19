import { describe, expect, it } from "vitest";
import { parseEventBody } from "@marketing/data/eventBodyFormat";
import { docToWriteup, writeupToDoc } from "./eventWriteupDoc";

const roundTrip = (markdown: string) => docToWriteup(writeupToDoc(markdown));
const paragraph = (...content: object[]) => ({
  type: "doc",
  content: [{ type: "paragraph", content }],
});
const text = (value: string, ...marks: object[]) => ({ type: "text", text: value, marks });

describe("event write-up editor conversion", () => {
  it("keeps every supported format through load and save", () => {
    const markdown = [
      "Hosted by **neighbors**, see [the *full* list](https://example.org/list) or https://example.org.",
      "Line one\\\nline two",
      "## What to expect",
      "- Live music\n- [Map](https://maps.example.com/x)\n- Dress **warm**",
      "### Steps",
      "3. Arrive\n4. Sing",
      "![Poster](https://cdn.example.com/p.webp)",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    ].join("\n\n");
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("repairs a hand-typed link that has a stray space", () => {
    expect(roundTrip("[Needs] (https://example.org/v) are here.")).toBe(
      "[Needs](https://example.org/v) are here.",
    );
  });

  it("keeps typed characters literal when they look like formatting", () => {
    for (const typed of ["- not a list", "## not a heading", "1. not a step", "a *b* c", "C:\\*dir\\"]) {
      expect(parseEventBody(docToWriteup(paragraph(text(typed))))).toEqual([
        { kind: "paragraph", text: typed },
      ]);
    }
  });

  it("moves spaces outside bold and drops empty lines at the edges", () => {
    const doc = paragraph(
      { type: "hardBreak" },
      text("Free ", { type: "bold" }),
      text("entry"),
      { type: "hardBreak" },
    );
    expect(docToWriteup(doc)).toBe("**Free** entry");
  });

  it("handles neighboring formatted runs and URLs with parentheses", () => {
    const doc = paragraph(
      text("a", { type: "italic" }),
      text("b", { type: "bold" }, { type: "italic" }),
      text("c", { type: "bold" }),
      text("d", { type: "link", attrs: { href: "https://example.org/x_(y)" } }),
    );
    expect(parseEventBody(docToWriteup(doc))).toEqual([
      {
        kind: "paragraph",
        text: "abcd",
        spans: [
          { text: "a", italic: true },
          { text: "b", bold: true, italic: true },
          { text: "c", bold: true },
          { text: "d", href: "https://example.org/x_%28y%29" },
        ],
      },
    ]);
  });

  it("saves an empty editor as an empty write-up", () => {
    expect(roundTrip("")).toBe("");
  });
});
