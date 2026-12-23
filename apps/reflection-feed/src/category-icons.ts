/** The built-in category icons. Each is drawn in `category-icon.tsx`. */
export type IconName = "book" | "cross" | "leaf" | "coin" | "heart" | "sun" | "bulb" | "notebook";

// Checked in order, so a category that mentions both "bible" and "money" gets the book.
const KEYWORDS: readonly (readonly [IconName, readonly string[]])[] = [
  ["book", ["bible", "scripture", "study", "book", "highlight", "reading", "read", "verse", "gospel"]],
  ["cross", ["sermon", "church", "faith", "prayer", "pray", "spirit", "god", "jesus", "christ", "worship", "ministry", "devotion", "watchman"]],
  ["leaf", ["easypeasy", "easy", "peasy", "quit", "recovery", "habit", "freedom", "growth", "addiction", "sober"]],
  ["coin", ["finance", "money", "budget", "invest", "saving", "savings", "business", "wealth", "income"]],
  ["heart", ["health", "fitness", "love", "relationship", "family", "marriage", "wellness", "body"]],
  ["sun", ["reflection", "reflections", "gratitude", "journal", "morning", "life", "daily", "thoughts"]],
  ["bulb", ["idea", "ideas", "learning", "learn", "lesson", "tech", "code", "work", "career", "skill"]],
];

/**
 * The icon for a category, chosen from words in its name: "Bible study" gets a book, "Finance" a coin,
 * "Easypeasy notes" a leaf. A name with no matching word gets a notebook.
 *
 * @param name - The category's stored or display name.
 * @returns The icon name.
 */
export function iconForCategory(name: string): IconName {
  const words = name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (const [icon, keywords] of KEYWORDS) {
    if (words.some((word) => keywords.includes(word))) {
      return icon;
    }
  }
  return "notebook";
}
