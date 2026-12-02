import { Input as BaseInput, Textarea } from "../ui/reading-surface";
import { ChevronDown } from "lucide-react";
import type { ComponentProps, InputHTMLAttributes, ReactNode } from "react";
import { Button } from "../ui/button";

export type Tone = "neutral" | "good" | "warn" | "bad";

export const SectionTitle = ({ children, desc }: { children: string; desc?: string }) => (
  <div className="settings-section-title mb-3">
    <h3 className="text-sm font-semibold leading-5 tracking-tight text-[var(--ui-text)]">{children}</h3>
    {desc && <p className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">{desc}</p>}
  </div>
);

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section className={`settings-card ${className}`}>
    {children}
  </section>
);

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <BaseInput
    {...props}
    className={`ui-field ${props.className || ""}`}
  />
);

export const TextArea = Textarea;

export const PrimaryBtn = (props: ComponentProps<typeof Button>) => (
  <Button {...props} variant="primary" />
);

export const SecondaryBtn = (props: ComponentProps<typeof Button>) => (
  <Button {...props} variant="secondary" />
);

export const DangerBtn = (props: ComponentProps<typeof Button>) => (
  <Button {...props} variant="danger" />
);

export function SettingsDisclosure({ title, description, children, ...props }: ComponentProps<"details"> & { title: string; description?: string }) {
  return (
    <details {...props} className="settings-disclosure-card">
      <summary className="settings-disclosure-summary">
        <span>
          <strong>{title}</strong>
          {description && <small>{description}</small>}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div className="settings-disclosure-body">{children}</div>
    </details>
  );
}

export function StatusBox({ message, tone = "neutral" }: { message: string; tone?: Tone }) {
  if (!message) return null;
  const cls = {
    neutral: "ui-status-muted ui-alert",
    good: "ui-alert-good",
    warn: "ui-alert-warn",
    bad: "ui-alert-bad",
  }[tone];
  return <div role={tone === "bad" ? "alert" : "status"} aria-live={tone === "bad" ? "assertive" : "polite"} className={`whitespace-pre-wrap ${cls}`}>{message}</div>;
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function daysSince(iso: string) {
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return Infinity;
  return Math.floor((Date.now() - time) / 86400000);
}

export function normalizeInputUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/api") return "/api";
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}
