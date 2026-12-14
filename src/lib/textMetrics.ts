// Match SQLite's stored word_count, computed in Rust from non-whitespace scalars.
const whitespace = /\p{White_Space}/u;
export function contentLength(text: string) {
  let length = 0;
  for (const character of text) if (!whitespace.test(character)) length++;
  return length;
}

// The import limit includes whitespace. Count code points without creating a
// temporary array containing every character of a multi-megabyte document.
export function characterCount(text: string) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.codePointAt(i)! > 0xffff) i++;
    count++;
  }
  return count;
}
