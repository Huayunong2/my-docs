import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUp, Keyboard, X } from "lucide-react";
import { isInteractionBlocked, pageLabels, pageShortcuts, prefersReducedMotion, scrollBehavior } from "../../lib/navigationInteractions";
import "./interactions.css";

export default function WorkspaceInteractions({
  pageKey,
  open,
  onOpenChange,
}: {
  pageKey: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [showTop, setShowTop] = useState(false);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const scrollTarget = useRef<HTMLElement | null>(null);
  const previousPage = useRef(pageKey);
  const mac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform);
  const modifier = mac ? "⌘" : "Ctrl";
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (
        event.key !== "?" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isInteractionBlocked(event) ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        )
      )
        return;
      event.preventDefault();
      onOpenChange(true);
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [onOpenChange]);
  useEffect(() => {
    setShowTop(false);
    scrollTarget.current = null;
    if (previousPage.current === pageKey) return;
    previousPage.current = pageKey;
    if (prefersReducedMotion()) return;
    const animation = document
      .getElementById("main-content")
      ?.animate([{ opacity: 0.78 }, { opacity: 1 }], {
        duration: 160,
        easing: "ease-out",
      });
    return () => animation?.cancel();
  }, [pageKey]);
  useEffect(() => {
    let frame = 0;
    const update = (event: Event) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        !target.closest("#main-content") ||
        target.closest('.cm-editor,textarea,[role="dialog"],[role="menu"]')
      )
        return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!target.isConnected || (scrollTarget.current !== target && target.scrollHeight <= target.clientHeight + 100)) return;
        scrollTarget.current = target;
        setShowTop(target.scrollTop > Math.max(400, target.clientHeight * 0.75));
      });
    };
    document.addEventListener("scroll", update, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", update, true);
    };
  }, [pageKey]);
  const groups = [
    { title: "页面跳转", items: Object.entries(pageShortcuts).map(([key, page]) => [pageLabels[page], `${modifier} ${key}`]) },
    { title: "常用操作", items: [
      ["快速跳转", `${modifier} K`], ["折叠侧边栏", `${modifier} B`],
      ["保存今日记录", `${modifier} S`], ["查看快捷键", "?"], ["关闭弹层", "Esc"],
    ] },
    { title: "复习", items: [["显示答案", "Space / Enter"], ["给答案评分", "1 – 4"]] },
  ];
  return (
    <>
      <div className="ix-reading-progress" aria-hidden="true" />
      {showTop && !open && (
        <button
          type="button"
          className="ix-back-top"
          aria-label="返回顶部"
          title="返回当前阅读区域顶部"
          onClick={() =>
            scrollTarget.current?.scrollTo({
              top: 0,
              behavior: scrollBehavior(),
            })
          }
        >
          <ArrowUp size={18} />
        </button>
      )}
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="ui-overlay fixed inset-0 z-[80]" />
          <Dialog.Content
            className="ix-shortcut-dialog"
            onOpenAutoFocus={() => {
              restoreFocus.current = document.activeElement as HTMLElement;
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (restoreFocus.current?.isConnected)
                restoreFocus.current.focus({preventScroll: true});
            }}
          >
            <header>
              <Dialog.Title>
                <Keyboard size={19} />
                快捷键
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="shell-icon"
                  aria-label="关闭快捷键"
                >
                  <X size={18} />
                </button>
              </Dialog.Close>
            </header>
            <Dialog.Description>
              输入文字时，导航快捷键不会接管编辑操作。
            </Dialog.Description>
            <div className="ix-groups">
              {groups.map(group => (
                <section key={group.title}>
                  <h3>{group.title}</h3>
                  <dl>
                    {group.items.map(([label, keys]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd><kbd>{keys}</kbd></dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
            <footer>在侧边栏用 ↑ ↓ 移动，按 Enter 打开。</footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
