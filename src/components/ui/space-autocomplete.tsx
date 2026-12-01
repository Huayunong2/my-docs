import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, Folder, Plus } from "lucide-react";
import type { KnowledgeProject } from "../../lib/api";
import { cn } from "../../lib/utils";
import { Input } from "./reading-surface";
import { Popover, PopoverAnchor, PopoverContent } from "./popover";

type SpaceAutocompleteProps = {
  spaces: KnowledgeProject[];
  value: string;
  onChange: (value: string) => void;
  onSelect?: (name: string) => void;
  onEnter?: () => void;
  onComma?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  ariaLabel: string;
  inputId?: string;
  excludedNames?: string[];
  inputClassName?: string;
  containerClassName?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  allowCustom?: boolean;
  showIcon?: boolean;
};

export default function SpaceAutocomplete({
  spaces,
  value,
  onChange,
  onSelect,
  onEnter,
  onComma,
  onKeyDown,
  placeholder = "选择空间",
  ariaLabel,
  inputId,
  excludedNames,
  inputClassName,
  containerClassName,
  disabled,
  autoFocus,
  allowCustom = true,
  showIcon = true,
}: SpaceAutocompleteProps) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const anchor = useRef<HTMLDivElement>(null);
  const listId = useId();
  const raw = value.trim();
  const query = raw.toLocaleLowerCase();
  const suggestions = useMemo(() => spaces
    .filter((space) => space.status !== "archived" && !excludedNames?.includes(space.name) && space.name.toLocaleLowerCase().includes(query))
    .sort((a, b) => {
      if (!query) return 0;
      const aPrefix = a.name.toLocaleLowerCase().startsWith(query);
      const bPrefix = b.name.toLocaleLowerCase().startsWith(query);
      return Number(bPrefix) - Number(aPrefix) || a.name.localeCompare(b.name, "zh-CN");
    })
    .slice(0, 7), [excludedNames, query, spaces]);
  const exact = suggestions.find((space) => space.name.toLocaleLowerCase() === query);
  const alreadySelected = excludedNames?.some((name) => name.toLocaleLowerCase() === query);
  const known = spaces.some((space) => space.status !== "archived" && space.name.toLocaleLowerCase() === query);
  const custom = allowCustom && raw && !known && !alreadySelected ? raw : "";
  const options = [...suggestions.map((space) => space.name), ...(custom ? [custom] : [])];
  const visible = open && !disabled;

  const close = () => {
    setHighlighted(-1);
    setOpen(false);
  };
  const select = (name: string) => {
    onChange(name);
    onSelect?.(name);
    close();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === "Escape" && visible) {
      event.preventDefault();
      close();
      return;
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length) {
      event.preventDefault();
      setOpen(true);
      const index = event.key === "ArrowDown"
        ? Math.min(highlighted + 1, options.length - 1)
        : highlighted < 0 ? options.length - 1 : Math.max(highlighted - 1, 0);
      setHighlighted(index);
      requestAnimationFrame(() => document.getElementById(`${listId}-${index}`)?.scrollIntoView({ block: "nearest" }));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const choice = visible ? options[highlighted] || exact?.name || (onSelect ? custom : "") : "";
      if (choice) select(choice);
      else if (!alreadySelected) onEnter?.();
      return;
    }
    if (onComma && (event.key === "," || event.key === "，")) {
      event.preventDefault();
      onComma();
      close();
    }
  };

  return (
    <Popover open={visible} onOpenChange={(next) => next ? setOpen(true) : close()}>
      <PopoverAnchor ref={anchor} className={cn("relative min-w-0", containerClassName)}>
        {showIcon && <Folder aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ui-text-subtle)]" size={15} />}
        <Input
          id={inputId}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setHighlighted(-1);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={cn("w-full min-w-0 pr-9", inputClassName || "ui-field h-11 pl-9")}
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-controls={visible ? listId : undefined}
          aria-expanded={visible}
          aria-activedescendant={visible && options[highlighted] ? `${listId}-${highlighted}` : undefined}
          role="combobox"
          disabled={disabled}
          autoFocus={autoFocus}
        />
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ui-text-subtle)] transition-transform",
            visible && "rotate-180",
          )}
          size={14}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        collisionPadding={12}
        collisionBoundary={anchor.current?.closest("[role=dialog], #main-content") ?? undefined}
        role="presentation"
        className="w-[var(--radix-popover-trigger-width)] min-w-0 max-w-[var(--radix-popover-content-available-width)] p-1.5"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (anchor.current?.contains(event.detail.originalEvent.target as Node)) event.preventDefault();
        }}
      >
        <div id={listId} role="listbox" aria-label="可选空间" className="max-h-[min(15rem,calc(var(--radix-popover-content-available-height)-12px))] overflow-y-auto overscroll-contain">
          {options.length === 0 && <p className="px-3 py-2 text-sm text-[var(--ui-text-muted)]">{alreadySelected ? "已添加此空间" : query ? "没有匹配的空间" : "暂无可选空间"}</p>}
          {suggestions.map((space, index) => (
            <button
              key={space.name}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === highlighted}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(space.name)}
              className="ui-command-item flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm aria-selected:bg-[var(--ui-surface-selected)]"
            >
              <Folder aria-hidden="true" size={16} className="shrink-0 text-[var(--ui-text-muted)]" />
              <span className="min-w-0">
                <span className="block break-words font-medium">{space.name}</span>
                <span className="block text-xs text-[var(--ui-text-muted)]">
                  {space.kind === "project" ? "项目" : "主题"} · {space.count} 个知识条目
                </span>
              </span>
            </button>
          ))}
          {custom && (
            <button
              id={`${listId}-${suggestions.length}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={highlighted === suggestions.length}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(custom)}
              className="ui-command-item flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm aria-selected:bg-[var(--ui-surface-selected)]"
            >
              <Plus size={16} className="shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-all">使用「{custom}」</span>
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
