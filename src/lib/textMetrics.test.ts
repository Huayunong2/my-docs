import { expect, it } from "vitest";
import { characterCount, contentLength } from "./textMetrics";

it("matches the stored word count for whitespace, punctuation and non-BMP characters", () => {
  expect(contentLength(" \t\r\n\u3000\u0085 ")).toBe(0);
  expect(contentLength("🏔 计划 𠀀 30%")).toBe(7);
  expect(contentLength("a\u0301")).toBe(2);
});

it("counts whitespace and surrogate pairs once when checking the import size", () => {
  for (const text of ["📝 知识\r\n", "\ud800\ud800\udc00", "👩‍💻", "笔记📝".repeat(400_000)]) {
    expect(characterCount(text)).toBe([...text].length);
  }
});
