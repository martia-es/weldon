/** Splits a Markdown document into its YAML frontmatter and body. */
export function splitFrontmatter(text: string): { yaml: string; body: string } | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  return match ? { yaml: match[1]!, body: match[2]! } : undefined;
}
