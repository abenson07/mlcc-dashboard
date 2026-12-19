"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { EditorContent, Node, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import {
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Redo2,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/patterns/primitives/Button";
import { Text } from "@/components/patterns/primitives/Text";
import { IconButton } from "@/components/patterns/shared/IconButton";
import { docToWriteup, writeupToDoc } from "@/lib/events/eventWriteupDoc";

/** Event pages have single-level lists, so list items hold one line of text and can't nest. */
const FlatListItem = Node.create({
  name: "listItem",
  priority: 110,
  content: "paragraph",
  defining: true,
  parseHTML: () => [{ tag: "li" }],
  renderHTML: () => ["li", 0],
  addKeyboardShortcuts() {
    const split = () => this.editor.commands.splitListItem(this.name);
    return {
      Enter: split,
      "Shift-Enter": split,
      "Shift-Tab": () => this.editor.commands.liftListItem(this.name),
    };
  },
});

// Only what the event page can show; anything else is dropped on paste.
const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    listItem: false,
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    strike: false,
    underline: false,
    link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: "https" },
  }),
  FlatListItem,
  Image,
];

/** "example.org" → "https://example.org", "a@b.org" → "mailto:a@b.org"; null if it isn't a link. */
function normalizeHref(input: string): string | null {
  const value = input.trim();
  if (!value || /\s/.test(value)) return null;
  if (/^(https?:\/\/|mailto:|tel:|\/)/i.test(value)) return value;
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(value)) return `mailto:${value}`;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#:].*)?$/i.test(value) ? `https://${value}` : null;
}

const EDITOR_CSS = `
.event-writeup .tiptap { min-height: 220px; outline: none; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
.event-writeup .tiptap > * { margin: 0 0 12px; }
.event-writeup .tiptap > *:last-child { margin-bottom: 0; }
.event-writeup .tiptap h2 { font-size: 20px; line-height: 1.3; font-weight: 700; }
.event-writeup .tiptap h3 { font-size: 16px; line-height: 1.35; font-weight: 700; }
.event-writeup .tiptap strong { font-weight: 700; }
.event-writeup .tiptap em { font-style: italic; }
.event-writeup .tiptap ul { list-style: disc; padding-left: 22px; }
.event-writeup .tiptap ol { list-style: decimal; padding-left: 22px; }
.event-writeup .tiptap li p { margin: 0; }
.event-writeup .tiptap a { color: var(--linear-color-accent); text-decoration: underline; cursor: text; }
.event-writeup .tiptap img { display: block; max-width: 100%; border-radius: 8px; }
.event-writeup .tiptap img.ProseMirror-selectednode { outline: 2px solid var(--linear-color-accent); }
`;

const inputStyle = {
  boxSizing: "border-box" as const,
  flex: 1,
  minWidth: 140,
  height: 28,
  paddingInline: 8,
  borderRadius: 6,
  border: "var(--linear-border-width) solid var(--linear-color-hairline)",
  background: "var(--linear-color-canvas)",
  color: "var(--linear-color-ink)",
  fontSize: 13,
  fontFamily: "inherit",
};

const barStyle = {
  display: "flex",
  flexWrap: "wrap" as const,
  alignItems: "center",
  gap: 6,
  padding: 8,
  borderBottom: "var(--linear-border-width) solid var(--linear-color-hairline)",
};

function LinkBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [url, setUrl] = useState<string>(editor.getAttributes("link").href ?? "");
  const [invalid, setInvalid] = useState(false);
  const isEditing = editor.isActive("link");

  function apply() {
    const href = normalizeHref(url);
    if (!href) {
      setInvalid(true);
      return;
    }
    const chain = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !isEditing) {
      chain.insertContent({ type: "text", text: url.trim(), marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain.setLink({ href }).run();
    }
    onClose();
  }

  return (
    <div style={barStyle}>
      <input
        autoFocus
        aria-label="Link address"
        aria-invalid={invalid}
        placeholder="Paste a web address"
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            apply();
          } else if (e.key === "Escape") {
            onClose();
            editor.commands.focus();
          }
        }}
        style={inputStyle}
      />
      <Button label={isEditing ? "Update link" : "Add link"} size="sm" variant="primary" onClick={apply} />
      {isEditing ? (
        <Button
          label="Remove link"
          size="sm"
          variant="secondary"
          onClick={() => {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
            onClose();
          }}
        />
      ) : null}
      <Button label="Cancel" size="sm" variant="secondary" onClick={onClose} />
      {invalid ? (
        <Text size="sm" color="secondary">
          That doesn’t look like a web address.
        </Text>
      ) : null}
    </div>
  );
}

/** Rich text editor for an event's page write-up. Reads and writes the stored Markdown. */
export function EventWriteupEditor({
  value,
  onChange,
  readOnly = false,
  onUploadImage,
  maxImageBytes,
}: {
  value: string;
  onChange: (markdown: string) => void;
  readOnly?: boolean;
  onUploadImage: (file: File) => Promise<string>;
  maxImageBytes: number;
}) {
  /** Last Markdown this editor produced or loaded, to tell outside changes from our own. */
  const currentRef = useRef(value);
  const fileRef = useRef<HTMLInputElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: writeupToDoc(value),
    editable: !readOnly,
    immediatelyRender: false,
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": "Event page write-up" },
    },
    onUpdate: ({ editor: ed }) => {
      const markdown = docToWriteup(ed.getJSON());
      currentRef.current = markdown;
      onChange(markdown);
    },
  });

  useEffect(() => {
    if (!editor || value === currentRef.current) return;
    currentRef.current = value;
    editor.commands.setContent(writeupToDoc(value), { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!readOnly, false);
  }, [editor, readOnly]);

  const active = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      bold: ed?.isActive("bold") ?? false,
      italic: ed?.isActive("italic") ?? false,
      h2: ed?.isActive("heading", { level: 2 }) ?? false,
      h3: ed?.isActive("heading", { level: 3 }) ?? false,
      bullets: ed?.isActive("bulletList") ?? false,
      numbers: ed?.isActive("orderedList") ?? false,
      link: ed?.isActive("link") ?? false,
      image: ed?.isActive("image") ?? false,
      alt: (ed?.getAttributes("image").alt as string | undefined) ?? "",
      canUndo: ed?.can().undo() ?? false,
      canRedo: ed?.can().redo() ?? false,
    }),
  });

  async function handleImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !editor) return;
    if (file.size > maxImageBytes) {
      setError(`That image is too large (max ${Math.round(maxImageBytes / 1024 / 1024)}MB). Try a smaller file.`);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const src = await onUploadImage(file);
      if (!editor.isDestroyed) editor.chain().focus().setImage({ src, alt: "" }).run();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload image");
    } finally {
      setUploading(false);
    }
  }

  const tool = (label: string, icon: ReactNode, onClick: () => void, isActive = false, isDisabled = false) => (
    <IconButton
      label={label}
      variant="ghost"
      size="md"
      icon={icon}
      onClick={onClick}
      isActive={isActive}
      isDisabled={isDisabled || !editor}
    />
  );
  const icon = { size: 15, strokeWidth: 1.75 };

  return (
    <div
      className="event-writeup"
      style={{
        boxSizing: "border-box",
        width: "100%",
        borderRadius: "var(--linear-radius-md)",
        border: "var(--linear-border-width) solid var(--linear-color-hairline)",
        background: "var(--linear-color-canvas)",
        color: "var(--linear-color-ink)",
      }}
    >
      <style>{EDITOR_CSS}</style>
      {!readOnly ? (
        <div role="toolbar" aria-label="Formatting" style={{ ...barStyle, gap: 2, padding: 4 }}>
          {tool("Heading", <Heading2 {...icon} />, () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), active?.h2)}
          {tool("Small heading", <Heading3 {...icon} />, () => editor?.chain().focus().toggleHeading({ level: 3 }).run(), active?.h3)}
          {tool("Bold", <Bold {...icon} />, () => editor?.chain().focus().toggleBold().run(), active?.bold)}
          {tool("Italic", <Italic {...icon} />, () => editor?.chain().focus().toggleItalic().run(), active?.italic)}
          {tool("Bullet list", <List {...icon} />, () => editor?.chain().focus().toggleBulletList().run(), active?.bullets)}
          {tool("Numbered list", <ListOrdered {...icon} />, () => editor?.chain().focus().toggleOrderedList().run(), active?.numbers)}
          {tool("Link", <Link2 {...icon} />, () => setLinkOpen((open) => !open), active?.link || linkOpen)}
          {tool(uploading ? "Uploading image" : "Add image", <ImagePlus {...icon} />, () => fileRef.current?.click(), false, uploading)}
          {tool("Undo", <Undo2 {...icon} />, () => editor?.chain().focus().undo().run(), false, !active?.canUndo)}
          {tool("Redo", <Redo2 {...icon} />, () => editor?.chain().focus().redo().run(), false, !active?.canRedo)}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void handleImage(e)} />
        </div>
      ) : null}
      {!readOnly && linkOpen && editor ? (
        <LinkBar editor={editor} onClose={() => setLinkOpen(false)} />
      ) : null}
      {!readOnly && active?.image ? (
        <div style={barStyle}>
          <input
            aria-label="Image description"
            placeholder="Describe this image for people who can’t see it"
            value={active.alt}
            onChange={(e) => editor?.commands.updateAttributes("image", { alt: e.target.value })}
            style={inputStyle}
          />
        </div>
      ) : null}
      {error ? (
        <div role="alert" style={barStyle}>
          <Text size="sm">{error}</Text>
        </div>
      ) : null}
      <div style={{ padding: 12 }}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
