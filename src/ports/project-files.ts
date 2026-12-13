export interface ProjectFiles {
  /** Throws for anything outside the project or holding secrets. */
  read(root: string, path: string): string;
  list(root: string): string[];
  /** Lines matching an extended regular expression, as "path:line: content". */
  search(root: string, pattern: string, limit: number): string[];
  /** Replaces `oldText`, or creates the file when it is empty. Only within `allowed`. */
  edit(root: string, path: string, oldText: string, newText: string, allowed: string[] | undefined): string;
}
