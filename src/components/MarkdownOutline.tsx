import { useEffect, useRef, useState, type RefObject } from "react";
import { ListTree } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Button } from "./ui/button";
import "./MarkdownOutline.css";

export default function MarkdownOutline({ surface, content, scrollSurface = false }: {
  surface: RefObject<HTMLDivElement | null>;
  content: string;
  scrollSurface?: boolean;
}) {
  const destination = useRef<HTMLHeadingElement | null>(null);
  const [headings, setHeadings] = useState<HTMLHeadingElement[]>([]);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const currentButton = useRef<HTMLButtonElement>(null);

  // Read geometry only when the user opens the menu, never for every scroll.
  const changeOpen = (next: boolean) => {
    if (next) {
      let viewport: HTMLElement | null = surface.current;
      while (viewport && !/^(auto|scroll)$/.test(getComputedStyle(viewport).overflowY)) {
        viewport = viewport.parentElement;
      }
      const top = viewport?.getBoundingClientRect().top ?? 0;
      const upcoming = headings.findIndex(heading => {
        const margin = parseFloat(getComputedStyle(heading).scrollMarginTop);
        return heading.getBoundingClientRect().top > top + Math.max(margin || 0, 20) + 4;
      });
      setCurrent(upcoming < 0 ? headings.length - 1 : Math.max(0, upcoming - 1));
    }
    setOpen(next);
  };

  useEffect(() => {
    const elements = surface.current?.querySelectorAll<HTMLHeadingElement>(
      ".markdown-content > :is(h1, h2, h3, h4, h5, h6)",
    );
    const next = Array.from(elements ?? []).filter((heading) => heading.textContent?.trim());
    setHeadings(next);
    if (!next.length) setOpen(false);
  }, [content, surface]);

  const firstLevel = headings.reduce((level, heading) => Math.min(level, Number(heading.tagName[1])), 6);

  if (!headings.length) return null;
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="small" className="md-outline-trigger" aria-label="正文目录">
          <ListTree size={16} aria-hidden="true" /> 目录
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="正文目录"
        className="md-outline"
        onOpenAutoFocus={event => {
          if (!currentButton.current) return;
          event.preventDefault();
          currentButton.current.focus({ preventScroll: true });
          currentButton.current.scrollIntoView({ block: "nearest" });
        }}
        onCloseAutoFocus={(event) => {
          const heading = destination.current;
          destination.current = null;
          if (!heading?.isConnected) return;
          event.preventDefault();
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
          const scroller = surface.current;
          if (!scrollSurface) heading.scrollIntoView({ block: "start" });
          else if (scroller) scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 20;
        }}
      >
        <p className="md-outline-title">正文目录 <span>{current + 1} / {headings.length}</span></p>
        <ol className="md-outline-list">
          {headings.map((heading, index) => (
            <li key={index} style={{ paddingInlineStart: Math.min(3, Number(heading.tagName[1]) - firstLevel) * 12 }}>
              <Button variant="ghost" className="md-outline-link" ref={current === index ? currentButton : undefined}
                aria-current={current === index ? "location" : undefined} onClick={() => {
                destination.current = heading;
                setOpen(false);
              }}>
                {heading.textContent}
              </Button>
            </li>
          ))}
        </ol>
      </PopoverContent>
    </Popover>
  );
}
