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
          <div className="st-mode-grid" role="group" aria-label="显示模式">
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
                  <span className="st-mode-preview" aria-hidden="true"><i /><b /></span>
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
          <div className="st-color-grid" role="group" aria-label="强调色">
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
                  {accentTheme === theme.id && <Check size={17} strokeWidth={2.5} />}
                </span>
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
