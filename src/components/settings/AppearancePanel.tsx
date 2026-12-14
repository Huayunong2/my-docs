import type { KeyboardEvent } from "react";
import { Checkbox } from "../ui/checkbox";
import { useSimpleDisplay, setSimpleDisplay } from "../../lib/simpleDisplay";
import { Button } from "../ui/button";
import { Card, SectionTitle } from "./shared";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { themeModeLabels, themeModes, type ThemeMode } from "../../lib/theme";

const themes = [
  { id: "", name: "靛蓝", color: "#6366f1" },
  { id: "violet", name: "紫罗兰", color: "#8b5cf6" },
  { id: "blue", name: "晴蓝", color: "#3b82f6" },
  { id: "emerald", name: "翡翠绿", color: "#10b981" },
  { id: "rose", name: "玫瑰红", color: "#f43f5e" },
  { id: "cyan", name: "青色", color: "#06b6d4" },
];
const icons = { system: Monitor, light: Sun, dark: Moon };

function moveChoice(event: KeyboardEvent<HTMLDivElement>) {
  const options = Array.from(event.currentTarget.querySelectorAll("button"));
  const index = options.indexOf(event.target as HTMLButtonElement);
  if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
  let next;
  switch (event.key) {
    case "ArrowLeft": next = (index - 1 + options.length) % options.length; break;
    case "ArrowRight": next = (index + 1) % options.length; break;
    case "Home": next = 0; break;
    case "End": next = options.length - 1; break;
    default: return;
  }
  event.preventDefault();
  options[next].focus();
  options[next].click();
}

function ModePreview({ dark }: { dark?: boolean }) {
  return (
    <svg className="st-window" viewBox="0 0 148 92" data-dark={!!dark} aria-hidden="true">
      <rect width="148" height="92" fill="var(--sample-bg)" />
      <path d="M0 0H34V92H0Z" fill="var(--sample-nav)" />
      <rect x="5" y="7" width="8" height="8" rx="2" fill="var(--ui-accent-solid)" />
      <rect x="4" y="23" width="26" height="9" rx="2" fill="var(--color-accent)" opacity=".24" />
      <path d="M9 27.5H24" stroke="var(--sample-accent)" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M9 40H23M9 50H20M9 60H24M9 83H18" stroke="var(--sample-muted)" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="43" y="9" width="27" height="5" rx="2" fill="var(--sample-ink)" />
      <rect x="119" y="7" width="20" height="9" rx="3" fill="var(--ui-accent-solid)" />
      <path d="M43 25H139M43 55H139" stroke="var(--sample-nav)" strokeWidth="2" />
      {[34, 64].map(y => <g key={y} transform={`translate(43 ${y})`}>
        <rect width="13" height="13" rx="4" fill="var(--color-accent)" opacity=".22" />
        <path d="M4 5H9M4 8H7" stroke="var(--sample-accent)" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="19" width="49" height="4" rx="2" fill="var(--sample-ink)" />
        <rect x="19" y="8" width="75" height="3" rx="1.5" fill="var(--sample-muted)" />
      </g>)}
    </svg>
  );
}

export default function AppearancePanel({
  accentTheme,
  onChangeAccentTheme,
  themeMode,
  onChangeThemeMode,
}: {
  accentTheme: string;
  onChangeAccentTheme: (theme: string) => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
}) {
  const simple = useSimpleDisplay();
  return (
    <div className="settings-panel-stack">
      <Card className="st-display-preferences">
        <SectionTitle>显示偏好</SectionTitle>
        <div className="st-preference-row">
          <div className="st-section-copy">
            <h4>显示模式</h4>
            <p>可随系统切换明暗主题。</p>
          </div>
          <div className="st-mode-grid" role="group" aria-label="显示模式" onKeyDown={moveChoice}>
            {themeModes.map(id => {
              const Icon = icons[id];
              return (
                <Button
                  key={id}
                  variant="secondary"
                  className="st-mode"
                  data-mode={id}
                  aria-pressed={themeMode === id}
                  onClick={() => onChangeThemeMode(id)}
                >
                  <span className="st-mode-preview" aria-hidden="true">
                    {id !== "dark" && <ModePreview />}
                    {id !== "light" && <ModePreview dark />}
                  </span>
                  <span className="st-mode-label"><Icon size={15} aria-hidden="true" />{themeModeLabels[id]}</span>
                </Button>
              );
            })}
          </div>
        </div>
        <div className="st-preference-row">
          <div className="st-section-copy">
            <h4>强调色</h4>
            <p>{themes.find(theme => theme.id === accentTheme)?.name ?? themes[0].name}</p>
          </div>
          <div className="st-color-grid" role="group" aria-label="强调色" onKeyDown={moveChoice}>
            {themes.map(theme => (
              <Button
                key={theme.id || "default"}
                variant="ghost"
                aria-label={theme.name}
                title={theme.name}
                aria-pressed={accentTheme === theme.id}
                onClick={() => onChangeAccentTheme(theme.id)}
              >
                <span className="st-color-swatch" style={{ backgroundColor: theme.color }} aria-hidden="true">
                  {accentTheme === theme.id && <Check size={15} strokeWidth={3} aria-hidden="true" />}
                </span>
                {theme.name}
              </Button>
            ))}
          </div>
        </div>
        <label className="st-preference-row st-simple-display">
          <span className="st-section-copy">
            <strong>简洁显示</strong>
            <small>在此设备隐藏装饰动画。</small>
          </span>
          <Checkbox id="settings-simple" type="checkbox" checked={simple} onChange={event => setSimpleDisplay(event.target.checked)} />
        </label>
      </Card>
    </div>
  );
}
