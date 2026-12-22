/**
 * Arranges rough notes into card-sized Markdown sections before they are imported.
 *
 * The shared importer starts a card at each `#` or `##` heading and nothing else. People's notes rarely
 * look like that, so the upload runs them through this first:
 *
 * - A line that is only a chapter marker ("Chapter 5- Brainwashing:", "Lesson 3", "Day 2: Rest") or a
 *   section word ("Preface:", "Introduction") becomes a `##` heading. Existing `#` and `##` headings stay.
 * - A section longer than {@link MAX_CARD_CHARS} is split into "(part 1 of 3)" cards at blank lines, or
 *   at sentence ends when a single paragraph is too long, so no sentence is cut in half.
 * - Bullets become "•", numbered points become "(1)" so the importer does not renumber them, and
 *   `*italic*` marks are removed (they would show as asterisks). Bold text and code blocks are kept.
 *
 * Arranging an already arranged file returns it unchanged, so uploading it again adds no duplicate
 * cards.
 */

/** About one phone screen of text: the longest a card is allowed to be before it is split. */
export const MAX_CARD_CHARS = 1200;

const SECTION_WORDS = "preface|prologue|foreword|introduction|conclusion|epilogue|afterword|summary|appendix";
const NAMED_SECTION = new RegExp(`^(?:#{3,6}\\s+)?(${SECTION_WORDS})\\s*:?\\s*$`, "i");
const NUMBERED_SECTION =
  /^(?:#{3,6}\s+)?(chapter|part|lesson|day|week|session|step|module)\s+(\d{1,4}|[ivxlc]{1,7})\b\s*([-–—:.])?\s*(.*?)\s*:?\s*$/i;
const HEADING = /^(#{1,2})\s+(.+?)\s*#*\s*$/;
const PART_SUFFIX = /\s*\(part \d+ of \d+\)$/i;
const FENCE = /^\s*(```|~~~)/;

/** A section: its title (null before the first heading) and its body lines. */
type Section = { title: string | null; lines: string[] };

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * The heading a plain line stands for, or null when it is ordinary text.
 *
 * A marker is short, uses an Arabic or upper-case Roman number, and reads like a title: after the
 * number comes nothing, a separator ("-", ":", "."), or a capitalised word, and it does not end with a
 * full stop or exclamation mark. So "Chapter 4- Nature:" and "Lesson 3 Faith" are headings, while
 * "Day 3 was hard." and "Part 2 of the plan is simple" stay text.
 *
 * @param line - One line of the file.
 * @returns The heading text, or null.
 */
export function markerTitle(line: string): string | null {
  const text = line.trim();
  if (text === "" || text.length > 90) {
    return null;
  }
  const named = NAMED_SECTION.exec(text);
  if (named?.[1]) {
    return capitalise(named[1]);
  }
  const numbered = NUMBERED_SECTION.exec(text);
  const keyword = numbered?.[1];
  const number = numbered?.[2];
  if (!numbered || !keyword || !number || !/^(\d+|[IVXLC]+)$/.test(number)) {
    return null;
  }
  const separator = numbered[3];
  const rest = (numbered[4] ?? "").replace(/:+$/, "").trim();
  if (rest !== "") {
    const titleLike = separator !== undefined || /^[A-Z0-9"'“(]/.test(rest);
    if (!titleLike || /[.!]$/.test(rest) || rest.split(/\s+/).length > 12) {
      return null;
    }
  }
  const label = `${capitalise(keyword)} ${number}`;
  return rest === "" ? label : `${label}: ${rest}`;
}

function sectionsOf(text: string): Section[] {
  const sections: Section[] = [{ title: null, lines: [] }];
  let inFence = false;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      inFence = !inFence;
    }
    if (!inFence && !FENCE.test(line)) {
      const heading = HEADING.exec(line);
      const title = heading?.[2] ?? markerTitle(line);
      if (title) {
        sections.push({ title: title.trim(), lines: [] });
        continue;
      }
    }
    sections[sections.length - 1]?.lines.push(line);
  }
  return sections;
}

/** Tidies one line of prose. Lines inside code blocks are never passed here. */
function tidyLine(line: string): string {
  let out = line.replace(/\s+$/, "");
  const numbered = /^(\s*)(\d{1,3})\.\s+(.*)$/.exec(out);
  if (numbered) {
    out = `${numbered[1]}(${numbered[2]}) ${numbered[3]}`;
  } else if (/^\s*[-*+]\s+/.test(out)) {
    out = out.replace(/^\s*[-*+]\s+/, "• ");
  } else if (/^\s*•(?!\s)/.test(out)) {
    out = out.replace(/^\s*•/, "◦ ");
  }
  // *word* and _word_ emphasis, but not **bold**, which becomes a highlight card.
  out = out.replace(/(?<![\w*])\*(?![\s*])([^*\n]+?)(?<![\s*])\*(?![\w*])/g, "$1");
  out = out.replace(/(?<![\w_])_(?![\s_])([^_\n]+?)(?<![\s_])_(?![\w_])/g, "$1");
  return out;
}

/** Splits a section body into blocks at blank lines, keeping each code block whole and untouched. */
function blocksOf(lines: readonly string[]): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let inFence = false;
  const flush = (): void => {
    const block = current.join("\n").trim();
    if (block !== "") {
      blocks.push(block);
    }
    current = [];
  };
  for (const line of lines) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      current.push(line.replace(/\s+$/, ""));
      continue;
    }
    if (inFence) {
      current.push(line);
    } else if (line.trim() === "") {
      flush();
    } else {
      current.push(tidyLine(line));
    }
  }
  flush();
  return blocks;
}

/** Breaks a block that is too long by itself at sentence ends, or at spaces as a last resort. */
function splitLongBlock(block: string): string[] {
  if (block.length <= MAX_CARD_CHARS || FENCE.test(block)) {
    return [block];
  }
  const pieces = block.split(/(?<=[.!?…])\s+/).flatMap((sentence) => {
    if (sentence.length <= MAX_CARD_CHARS) {
      return [sentence];
    }
    const words: string[] = [];
    let line = "";
    for (const word of sentence.split(/\s+/)) {
      if (line !== "" && line.length + 1 + word.length > MAX_CARD_CHARS) {
        words.push(line);
        line = word;
      } else {
        line = line === "" ? word : `${line} ${word}`;
      }
    }
    return line === "" ? words : [...words, line];
  });
  const out: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current !== "" && current.length + 1 + piece.length > MAX_CARD_CHARS) {
      out.push(current);
      current = piece;
    } else {
      current = current === "" ? piece : `${current} ${piece}`;
    }
  }
  return current === "" ? out : [...out, current];
}

/** Groups blocks into parts of at most {@link MAX_CARD_CHARS} characters when joined. */
function partsOf(blocks: readonly string[]): string[][] {
  const parts: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const block of blocks.flatMap(splitLongBlock)) {
    const added = current.length === 0 ? block.length : size + 2 + block.length;
    if (current.length > 0 && added > MAX_CARD_CHARS) {
      parts.push(current);
      current = [block];
      size = block.length;
    } else {
      current.push(block);
      size = added;
    }
  }
  if (current.length > 0) {
    parts.push(current);
  }
  return parts;
}

/**
 * Arranges rough Markdown or plain-text notes into card-sized sections (see the module comment).
 *
 * @param text - The uploaded file's text.
 * @returns Markdown with one `##` heading per card. Text before the first heading stays untitled, or
 * becomes "Part 1 of N" cards when it is too long for one card. Headings with no text under them, and
 * wordless scraps before the first heading, are left out.
 */
export function arrangeNotes(text: string): string {
  const normalised = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const out: string[] = [];
  for (const section of sectionsOf(normalised)) {
    const blocks = blocksOf(section.lines);
    // A heading with nothing under it, or a stray scrap with no words ("2.") before the first
    // heading, would only make an empty-looking card.
    if (blocks.length === 0 || (section.title === null && !/\p{L}/u.test(blocks.join("")))) {
      continue;
    }
    const parts = partsOf(blocks);
    // A title that already ends in "(part 2 of 3)" came from an earlier arrangement and fits in one card.
    const base = section.title?.replace(PART_SUFFIX, "") ?? null;
    parts.forEach((part, index) => {
      const body = part.join("\n\n");
      if (parts.length === 1) {
        out.push(section.title === null ? `${body}\n` : `## ${section.title}\n\n${body}\n`);
        return;
      }
      const label = `part ${index + 1} of ${parts.length}`;
      const heading = base === null ? capitalise(label) : `${base} (${label})`;
      out.push(`## ${heading}\n\n${body}\n`);
    });
  }
  return out.join("\n");
}
