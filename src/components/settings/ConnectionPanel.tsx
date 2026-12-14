import AgentPanel from "./AgentPanel";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ClipboardCopy, Eye, EyeOff, Link2, Trash2 } from "lucide-react";
import * as api from "../../lib/api";
import { copyText } from "../../lib/clipboard";
import { IconButton } from "../ui/button";
import { useConfirmDialog } from "../ui/Feedback";
import { Field } from "../ui/reading-surface";
import RuntimeOverview from "./RuntimeOverview";
import { Card, DangerBtn, Input, PrimaryBtn, SecondaryBtn, SectionTitle, SettingsDisclosure, StatusBox, type Tone, normalizeInputUrl } from "./shared";

export default function ConnectionPanel({
  onConnectionSaved,
  onDirtyChange,
}: {
  onConnectionSaved?: (message?: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(() => ({ url: api.getServerUrl(), token: api.getApiToken() }));
  const [serverUrl, setServerUrl] = useState(saved.url);
  const [token, setToken] = useState(saved.token);
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [feedback, setFeedback] = useState<{ scope: "form" | "address" | "advanced"; message: string; tone: Tone } | null>(null);
  const { confirm, dialog } = useConfirmDialog();

  const savedUrl = normalizeInputUrl(saved.url);
  const unconfigured = api.isDesktopClient() && !saved.url.trim();
  const displayUrl = savedUrl.startsWith("/") ? window.location.origin + savedUrl : savedUrl;
  const isDirty = normalizeInputUrl(serverUrl) !== savedUrl || token.trim() !== saved.token.trim();
  const urlWarning = api.validateServerUrl(serverUrl);
  const urlIsInvalid = Boolean(urlWarning && !urlWarning.includes("公网 HTTP"));
  const localAiLink = api.getLocalAiAccessUrl();

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const testConnection = async (save: boolean) => {
    if (busy) return;
    setFeedback(null);
    if (urlIsInvalid) {
      document.getElementById("server-url")?.focus();
      return;
    }
    const candidateUrl = normalizeInputUrl(serverUrl);
    const headers = new Headers();
    const storedToken = !save && candidateUrl === savedUrl ? api.getApiTokenForUrl(candidateUrl) : "";
    const requestToken = token.trim() || storedToken;
    if (requestToken) headers.set("Authorization", `Bearer ${requestToken}`);
    setBusy(save ? "save" : "test");
    try {
      const response = await fetch(`${candidateUrl}/articles?page=1&page_size=1`, { headers });
      if (!response.ok) {
        setFeedback({
          scope: "form",
          tone: "bad",
          message: response.status === 401
            ? "访问令牌无效。核对服务器上的令牌后重试。"
            : `服务器返回 HTTP ${response.status}，请检查服务地址和运行状态。`,
        });
        return;
      }
      if (save) {
        api.setServerUrl(serverUrl);
        api.setApiToken(token);
        const next = { url: candidateUrl, token: token.trim() };
        setSaved(next);
        setServerUrl(next.url);
        setToken(next.token);
        setShowToken(false);
        void queryClient.resetQueries({ queryKey: ["runtimeHealth"] });
        const message = "连接已验证，配置已保存到此设备。";
        setFeedback({ scope: "form", tone: "good", message });
        window.setTimeout(() => onConnectionSaved?.(message), 0);
      } else {
        setFeedback({ scope: "form", tone: "good", message: "连接测试通过。" });
      }
    } catch (e) {
      setFeedback({ scope: "form", tone: "bad", message: `无法连接：${api.getErrorMessage(e)}` });
    } finally {
      setBusy(null);
    }
  };

  const clearLocalConfig = async () => {
    const ok = await confirm({
      title: "清除此设备的连接配置？",
      message: "将移除此设备保存的服务器地址和访问令牌。服务器上的数据会保留。",
      confirmText: "清除配置",
      danger: true,
    });
    if (!ok) return;
    api.setServerUrl("");
    api.setApiToken("");
    const next = { url: api.getServerUrl(), token: api.getApiToken() };
    setSaved(next);
    setServerUrl(next.url);
    setToken(next.token);
    setShowToken(false);
    void queryClient.resetQueries({ queryKey: ["runtimeHealth"] });
    setFeedback({ scope: "advanced", tone: "good", message: "已清除此设备的连接配置。" });
  };

  const copy = async (scope: "address" | "advanced", value: string, label: string) => {
    try {
      await copyText(value);
      setFeedback({ scope, tone: "good", message: `已复制${label}。` });
    } catch {
      setFeedback({ scope, tone: "bad", message: "无法访问剪贴板，请选中文字手动复制。" });
    }
  };

  const feedbackFor = (scope: NonNullable<typeof feedback>["scope"]) =>
    feedback?.scope === scope && <StatusBox message={feedback.message} tone={feedback.tone} />;

  return (
    <div className="settings-panel-stack">
      <Card>
        <SectionTitle desc="地址和令牌在测试通过后保存到此设备。">服务端连接</SectionTitle>
        <form noValidate onSubmit={event => { event.preventDefault(); void testConnection(true); }} className="settings-form">
          <div className="settings-field-grid">
            <Field
              id="server-url"
              label="服务器地址"
              aria-label="服务器地址"
              value={serverUrl}
              help={urlWarning
                ? <span id="server-url-hint" className={urlIsInvalid ? "text-[var(--ui-danger-text)]" : "text-[var(--ui-warning-text)]"}>{urlWarning}</span>
                : <span id="server-url-hint">同源访问可使用 /api，远程连接请填写完整地址。</span>}
              onChange={event => { setServerUrl(event.target.value); setFeedback(null); }}
              placeholder="https://服务器地址/api"
              aria-describedby="server-url-hint"
              aria-invalid={urlIsInvalid}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              disabled={busy !== null}
            />
            <div className="settings-field">
              <label htmlFor="server-token">访问令牌</label>
              <div className="settings-secret-field">
                <Input
                  id="server-token"
                  type={showToken ? "text" : "password"}
                  value={token}
                  onChange={event => { setToken(event.target.value); setFeedback(null); }}
                  placeholder="粘贴服务器令牌"
                  aria-describedby="server-token-hint"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={busy !== null}
                />
                <IconButton label={showToken ? "隐藏令牌" : "显示令牌"} variant="ghost" onClick={() => setShowToken(visible => !visible)}>
                  {showToken ? <EyeOff size={17} /> : <Eye size={17} />}
                </IconButton>
              </div>
              <span id="server-token-hint">令牌在此设备上保存，请妥善保管。</span>
            </div>
          </div>
          {feedbackFor("form")}
          <div className="settings-form-actions">
            {isDirty && <SecondaryBtn disabled={busy !== null} onClick={() => {
              setServerUrl(saved.url);
              setToken(saved.token);
              setShowToken(false);
              setFeedback(null);
            }}>放弃修改</SecondaryBtn>}
            <SecondaryBtn onClick={() => void testConnection(false)} loading={busy === "test"} disabled={busy !== null}>
              {busy === "test" ? "测试中…" : "仅测试连接"}
            </SecondaryBtn>
            <PrimaryBtn type="submit" loading={busy === "save"} disabled={busy !== null}>
              {busy === "save" ? "正在验证…" : "测试并保存"}
            </PrimaryBtn>
          </div>
        </form>
        {!unconfigured && (
          <div className="settings-saved-address">
            <div>
              <span>当前 API 地址</span>
              <code>{displayUrl}</code>
            </div>
            <IconButton label="复制已保存 API 地址" onClick={() => void copy("address", displayUrl, "API 地址")}>
              <ClipboardCopy size={16} aria-hidden="true" />
            </IconButton>
            {feedbackFor("address")}
          </div>
        )}
      </Card>

      {!unconfigured && <AgentPanel key={saved.url} />}
      <RuntimeOverview serverUrl={saved.url} />
      <SettingsDisclosure title="本机连接配置" description="清除地址和令牌，或查看本机测试入口。">
        {localAiLink && (
          <section className="settings-disclosure-section">
            <SectionTitle desc="链接仅在本机开发环境使用，通过会话令牌提供只读访问。">本地 AI 访问</SectionTitle>
            <div className="settings-inline-fields">
              <Input readOnly value={localAiLink} aria-label="本地 AI 访问链接" />
              <SecondaryBtn onClick={() => void copy("advanced", localAiLink, "本地测试链接")}><Link2 size={16} />复制链接</SecondaryBtn>
            </div>
          </section>
        )}
        <section className="settings-disclosure-section">
          <p className="settings-help">清除地址和令牌后，将使用此设备的默认连接。</p>
          <DangerBtn onClick={() => void clearLocalConfig()} disabled={busy !== null}><Trash2 size={16} />清除本机配置</DangerBtn>
          {feedbackFor("advanced")}
        </section>
      </SettingsDisclosure>
      {dialog}
    </div>
  );
}
