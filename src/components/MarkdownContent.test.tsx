import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import MarkdownContent from "./MarkdownContent";

describe("MarkdownContent", () => {
  it("keeps wiki navigation usable after sanitization and renders ordinary text without a destination", () => {
    const content = "[[C++ 进度 50%|查看进度]]";
    const link = renderToStaticMarkup(<MarkdownContent content={content} onWikiLink={() => {}} />);
    expect(link).toContain("ui-wiki-link");
    expect(link).toContain("查看进度");
    expect(link).not.toContain('href=""');
    const text = renderToStaticMarkup(<MarkdownContent content={content} />);
    expect(text).not.toMatch(/<a |<button /);
    expect(text).toContain("查看进度");
  });

  it("keeps unsafe schemes inert and malformed wiki fragments readable", () => {
    const content = "[异常](#wiki/%FF) [跳转](javascript:alert) ![图片](javascript:alert) [资料](https://example.org)";
    const markup = renderToStaticMarkup(<MarkdownContent content={content} onWikiLink={() => {}} />);
    expect(markup).toContain("异常");
    expect(markup).not.toContain("javascript:");
    expect(markup).toContain('href="https://example.org"');
  });

  it("does not interrupt a live preview with an unpaired surrogate in a link", () => {
    const markup = renderToStaticMarkup(<MarkdownContent content={"[[草稿\uD800]]"} onWikiLink={() => {}} />);
    expect(markup).toContain("草稿");
  });
  it("renders C++ fences with highlight tokens while keeping the language label", () => {
    const markup = renderToStaticMarkup(
      <MarkdownContent content={"```cpp\n#include <iostream>\nint main() { return 0; }\n```"} />,
    );

    expect(markup).toContain('data-language="cpp"');
    expect(markup).toContain("hljs");
    expect(markup).toContain("include");
  });

  it("shows a repair action for malformed fences without changing content", () => {
    const onRepairContent = () => undefined;
    const markup = renderToStaticMarkup(
      <MarkdownContent content={"1```cpp\nint main() {}"} onRepairContent={onRepairContent} />,
    );

    expect(markup).toContain("Markdown 围栏需要修复");
    expect(markup).toContain("应用修复");
  });

  it("uses a read-only copy action when no repair callback is supplied", () => {
    const markup = renderToStaticMarkup(
      <MarkdownContent content={"```cpp\nint main() {}"} />,
    );

    expect(markup).toContain("复制修正版");
  });

  it("keeps an unknown language readable instead of guessing", () => {
    const markup = renderToStaticMarkup(
      <MarkdownContent content={"```not-a-real-language\nplain text\n```"} />,
    );

    expect(markup).toContain('data-language="not-a-real-language"');
    expect(markup).toContain("plain text");
  });
});
