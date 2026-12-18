import { describe, expect, it } from "vitest";
import { parseEventBody } from "../../../mlcc-website/data/eventBodyFormat";

describe("parseEventBody", () => {
  it("keeps plain write-ups as one paragraph per blank-line chunk", () => {
    expect(parseEventBody("Para one.\n\nPara two\nstill two.\n\n\nPara three.")).toEqual([
      { kind: "paragraph", text: "Para one." },
      { kind: "paragraph", text: "Para two\nstill two." },
      { kind: "paragraph", text: "Para three." },
    ]);
  });

  it("reads headings, bullet lists and link bullets", () => {
    const body = [
      "Neighbors are hosting this one.",
      "",
      "## What to expect",
      "- Live music",
      "* Dress warm",
      "- [Map to the shelter](https://maps.example.com/x)",
      "",
      "### Good to know",
      "Bring a friend.",
    ].join("\n");

    expect(parseEventBody(body)).toEqual([
      { kind: "paragraph", text: "Neighbors are hosting this one." },
      { kind: "heading", text: "What to expect", size: "h5" },
      {
        kind: "list",
        items: [
          "Live music",
          "Dress warm",
          { text: "Map to the shelter", href: "https://maps.example.com/x" },
        ],
      },
      { kind: "heading", text: "Good to know", size: "h6" },
      { kind: "paragraph", text: "Bring a friend." },
    ]);
  });

  it("ends a list when a paragraph line follows without a blank line", () => {
    expect(parseEventBody("- One\n- Two\nAfter the list.")).toEqual([
      { kind: "list", items: ["One", "Two"] },
      { kind: "paragraph", text: "After the list." },
    ]);
  });

  it("reads images and YouTube links on their own line", () => {
    const body = [
      "![Caroling poster](https://cdn.example.com/poster.webp)",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?t=5",
    ].join("\n");

    expect(parseEventBody(body)).toEqual([
      { kind: "image", src: "https://cdn.example.com/poster.webp", alt: "Caroling poster" },
      { kind: "video", youtubeId: "dQw4w9WgXcQ", title: "Event video" },
      { kind: "video", youtubeId: "dQw4w9WgXcQ", title: "Event video" },
    ]);
  });

  it("leaves links and markers inside a sentence as text", () => {
    expect(
      parseEventBody("See https://youtu.be/dQw4w9WgXcQ for more - or #2 on the list."),
    ).toEqual([
      { kind: "paragraph", text: "See https://youtu.be/dQw4w9WgXcQ for more - or #2 on the list." },
    ]);
  });
});
