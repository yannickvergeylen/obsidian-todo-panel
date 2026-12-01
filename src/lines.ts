import type { TodoRef } from "./types";

/** Ids are `path:line`; a path may contain colons, the line number never does. */
export function makeId(path: string, line: number) {
  return `${path}:${line}`;
}

export function parseId(id: string) {
  const i = id.lastIndexOf(":");
  return { path: id.slice(0, i), line: Number(id.slice(i + 1)) };
}

/**
 * Where a todo's line is now: at the line number it was listed at, else the nearest line with exactly
 * the same text. -1 when it is gone or changed.
 */
export function locate(lines: string[], line: number, raw: string) {
  if (lines[line] === raw) return line;
  // Until both sides are out of the file; the file may have shrunk below the listed line number.
  for (let distance = 1; line - distance >= 0 || line + distance < lines.length; distance++) {
    if (lines[line - distance] === raw) return line - distance;
    if (lines[line + distance] === raw) return line + distance;
  }
  return -1;
}

/**
 * `locate` for listed todos (in file order): the one with the same text as `ref`, nearest to where `ref`
 * was listed; the earlier one on a tie.
 */
export function nearestMatch<T extends TodoRef>(candidates: T[], ref: TodoRef): T | undefined {
  const wanted = parseId(ref.id).line;
  let best: T | undefined;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    if (candidate.raw !== ref.raw) continue;
    const distance = Math.abs(parseId(candidate.id).line - wanted);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * `data` with `text` added as the last line, ending lines like the file does (CRLF when it has any).
 * `line` is the new line's index and `raw` how it reads in the file (with its `\r` under CRLF).
 */
export function appendLine(data: string, text: string) {
  const crlf = data.includes("\r\n");
  const eol = crlf ? "\r\n" : "\n";
  const endsWithNewline = data === "" || data.endsWith("\n");
  const lineCount = data.split("\n").length;
  return {
    data: `${data}${endsWithNewline ? "" : eol}${text}${eol}`,
    line: endsWithNewline ? lineCount - 1 : lineCount,
    raw: text + (crlf ? "\r" : ""),
  };
}
