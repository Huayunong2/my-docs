import { Checkbox } from "../ui/checkbox";
import { type ReactNode, useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Eye, EyeOff } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { IconButton } from "../ui/button";
import * as api from "../../lib/api";
import { InlineError, LoadingState, useConfirmDialog } from "../ui/Feedback";

import { Card, Input, PrimaryBtn, SecondaryBtn, SectionTitle, SettingsDisclosure, StatusBox, type Tone, TextArea } from "./shared";

type AIForm = {
  baseUrl: string;
  model: string;
};

const DEFAULT_FORM: AIForm = {
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
};

const TEST_SAMPLE = "今天完成了设置页的连接流程，并记录了一个需要在下周复查的设计决策。";

function formFromConfig(config: api.AiConfig): AIForm {
  return {
    baseUrl: config.base_url,
    model: config.model,
  };
}

export default function AIPanel({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const queryClient = useQueryClient();
  const [testContent, setTestContent] = useState("");
  const [testResult, setTestResult] = useState("");
  const [tone, setTone] = useState<Tone>("neutral");
  const [loading, setLoading] = useState(false);
  const [config, setConfig] = useState<api.AiConfig | null>(null);
  const [form, setForm] = useState<AIForm>(DEFAULT_FORM);
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState("");
  const [configMessage, setConfigMessage] = useState("");
  const [configTone, setConfigTone] = useState<Tone>("neutral");
  const [configSaving, setConfigSaving] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [routingMounted, setRoutingMounted] = useState(false);
  const routing = useQuery({
    queryKey: ["settingsModule", "routing"],
    queryFn: () => import("./AIRoutingPanel"),
    enabled: routingMounted,
    staleTime: Infinity,
  });
  const AIRoutingPanel = routing.data?.default;
  const [routingDirty, setRoutingDirty] = useState(false);
  const { confirm, dialog } = useConfirmDialog();

  const loadConfig = async () => {
    setConfigLoading(true);
    setConfigError("");
    try {
      const next = await api.getAiConfig();
      setConfig(next);
      setForm(formFromConfig(next));
      setApiKey("");
      setClearApiKey(false);
      setConfigMessage("");
      setValidationError("");
    } catch (e) {
      setConfigError(api.getErrorMessage(e));
    } finally {
      setConfigLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const updateForm = (field: keyof AIForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setValidationError("");
    setConfigMessage("");
  };

  const configDirty = Boolean(config && (
    form.baseUrl.trim().replace(/\/+$/, "") !== config.base_url
    || form.model.trim() !== config.model
    || apiKey.trim()
    || clearApiKey
  ));
  const overallDirty = Boolean(configDirty || routingDirty);

  useEffect(() => {
    onDirtyChange?.(overallDirty);
  }, [onDirtyChange, overallDirty]);

  const reloadConfig = async () => {
    if (configDirty) {
      const ok = await confirm({
        title: "放弃未保存的 AI 配置？",
        message: "重新加载会丢弃当前页面上的 API 地址、默认模型和 API Key 修改。继续？",
        confirmText: "放弃并重新加载",
        danger: true,
      });
      if (!ok) return;
    }
    await loadConfig();
  };

  const saveConfig = async () => {
    if (!config || configSaving) return;
    setConfigMessage("");
    setConfigTone("neutral");
    setValidationError("");
    const baseUrl = form.baseUrl.trim().replace(/\/+$/, "");
    const model = form.model.trim();
    if (!/^https?:\/\/\S+$/i.test(baseUrl)) {
      setValidationError("请输入以 http:// 或 https:// 开头的兼容 API 地址。");
      return;
    }
    if (!model) {
      setValidationError("默认模型 ID 不能为空，请填写服务商提供的模型名称。");
      return;
    }
    if (model.length > 160) {
      setValidationError("默认模型 ID 不能超过 160 个字符。");
      return;
    }
    if (clearApiKey && apiKey.trim()) {
      setValidationError("清除 API Key 时不要同时填写新的 API Key。");
      return;
    }

    const payload: api.UpdateAiConfigPayload = {
      base_url: baseUrl,
      model,
      temperature: config.temperature,
      max_tokens: config.max_tokens,
      timeout_secs: config.timeout_secs,
      retries: config.retries,
      min_interval_ms: config.min_interval_ms,
    };
    if (clearApiKey) {
      payload.clear_api_key = true;
    } else if (apiKey.trim()) {
      payload.api_key = apiKey.trim();
    }

    if (clearApiKey && !await confirm({
      title: "清除已保存的 API Key？",
      message: "清除后，AI 请求将暂停，直到保存新的 Key。",
      confirmText: "清除并保存",
      danger: true,
    })) return;

    setConfigSaving(true);
    try {
      const next = await api.updateAiConfig(payload);
      setConfig(next);
      setForm(formFromConfig(next));
      setApiKey("");
      setClearApiKey(false);
      setConfigMessage("已保存，下次 AI 请求时生效。");
      setConfigTone("good");
      void queryClient.invalidateQueries({ queryKey: ["runtimeHealth"] });
    } catch (e) {
      setConfigMessage(api.getErrorMessage(e));
      setConfigTone("bad");
    } finally {
      setConfigSaving(false);
    }
  };

  const test = async () => {
    if (loading || !testContent.trim() || overallDirty) return;
    setLoading(true);
    setTestResult("");
    setTone("neutral");
    try {
      const d = await api.summarizeWithAI({ content: testContent });
      setTestResult(d.summary);
      setTone("good");
    } catch (e) {
      setTestResult(api.getErrorMessage(e));
      setTone("bad");
    }
    setLoading(false);
  };

  const keySourceLabel = config?.api_key_source === "settings"
    ? "设置页"
    : config?.api_key_source === "environment"
      ? "环境变量"
      : "未配置";

  return (
    <div className="settings-panel-stack">
      <div className="flex justify-end">
        <SecondaryBtn onClick={event => window.dispatchEvent(new CustomEvent("ai-tasks-open", { detail: event.currentTarget }))}>
          查看 AI 用量与任务
        </SecondaryBtn>
      </div>
      <Card>
        <div className="settings-section-header">
          <SectionTitle>模型服务</SectionTitle>
          {config && (
            <span className={`settings-state ${config.api_key_configured ? "ui-status-success" : "ui-status-warning"}`}>
              {config.api_key_configured ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
              {config.api_key_configured ? "已配置 Key" : "缺少 Key"}
            </span>
          )}
        </div>

        {configLoading ? (
          <div className="grid gap-3">
            <div className="ui-skeleton h-20 rounded-xl sm:col-span-2" />
            <div className="ui-skeleton h-20 rounded-xl" />
            <div className="ui-skeleton h-20 rounded-xl" />
          </div>
        ) : configError || !config ? (
          <div className="grid gap-3">
            <StatusBox
              tone="bad"
              message={configError.includes("令牌")
                ? "无法读取 AI 配置。请先到“连接服务”保存有效的服务器令牌。"
                : `加载 AI 配置失败：${configError}`}
            />
            <SecondaryBtn onClick={() => void reloadConfig()} className="sm:w-auto">
              重试
            </SecondaryBtn>
          </div>
        ) : (
          <form noValidate className="settings-form" onSubmit={event => { event.preventDefault(); void saveConfig(); }}>
            <div className="settings-field-grid">
              <ConfigField
                id="ai-base-url"
                label="API 地址"
                description="服务商提供的兼容 API 根地址。"
                className="settings-field-wide"
              >
                <Input
                  id="ai-base-url"
                  value={form.baseUrl}
                  onChange={(event) => updateForm("baseUrl", event.target.value)}
                  placeholder="https://api.openai.com/v1"
                  aria-describedby="ai-base-url-description"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  disabled={configSaving}
                  className="h-11 font-mono text-xs sm:text-sm"
                />
              </ConfigField>
              <ConfigField
                id="ai-model"
                label="默认模型 ID"
                description="保存高级路由后，任务将按模型档案运行。"
              >
                <Input
                  id="ai-model"
                  value={form.model}
                  onChange={(event) => updateForm("model", event.target.value)}
                  placeholder="例如：gpt-4o-mini"
                  aria-describedby="ai-model-description"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  disabled={configSaving}
                  className="h-11 font-mono text-xs sm:text-sm"
                />
              </ConfigField>
              <ConfigField id="ai-api-key" label="服务商 API Key" description={`来源：${keySourceLabel}。留空以保留已有 Key。`}>
                <div className="settings-secret-field">
                  <Input
                    id="ai-api-key"
                    type={showApiKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(event) => {
                      setApiKey(event.target.value);
                      if (event.target.value.trim()) setClearApiKey(false);
                      setConfigMessage("");
                    }}
                    placeholder={config.api_key_configured ? "输入新 Key 以替换" : "粘贴 API Key"}
                    aria-describedby="ai-api-key-description"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="off"
                    disabled={clearApiKey || configSaving}
                  />
                  <IconButton
                    variant="ghost"
                    onClick={() => setShowApiKey(visible => !visible)}
                    label={showApiKey ? "隐藏 API Key" : "显示 API Key"}
                    disabled={clearApiKey || configSaving}
                  >
                    {showApiKey ? <EyeOff size={17} /> : <Eye size={17} />}
                  </IconButton>
                </div>
                {config?.api_key_configured && config.api_key_source === "settings" && (
                  <label className="mt-2 flex min-h-10 items-center gap-2 text-xs text-[var(--ui-text-muted)]">
                    <Checkbox
                      type="checkbox"
                      checked={clearApiKey}
                      onChange={(event) => {
                        setClearApiKey(event.target.checked);
                        setConfigMessage("");
                      }}
                      className="accent-[var(--ui-accent-solid)]"
                      disabled={configSaving}
                    />
                    清除当前 API Key
                  </label>
                )}
              </ConfigField>
            </div>

            <StatusBox
              tone={validationError ? "bad" : configTone}
              message={validationError || configMessage}
            />
            <div className="settings-form-actions">
              <SecondaryBtn onClick={() => void reloadConfig()} disabled={configSaving}>
                {configDirty ? "放弃修改" : "重新读取"}
              </SecondaryBtn>
              <PrimaryBtn type="submit" loading={configSaving} disabled={!configDirty}>
                {configSaving ? "保存中…" : "保存 AI 配置"}
              </PrimaryBtn>
            </div>
          </form>
        )}
      </Card>

      <SettingsDisclosure
        id="settings-routing" tabIndex={-1}
        title="高级路由与模型档案"
        description="为每日总结、知识提取和周期回顾指定模型。"
        onToggle={event => { if (event.currentTarget.open) setRoutingMounted(true); }}
      >
        {routingMounted && routing.isPending && <LoadingState label="正在打开模型档案…" rows={2} />}
        {routingMounted && routing.isError && <InlineError message="无法打开模型档案。" onRetry={() => void routing.refetch()} retrying={routing.isFetching} />}
        {routingMounted && AIRoutingPanel && <AIRoutingPanel
          onSaved={() => void queryClient.invalidateQueries({ queryKey: ["runtimeHealth"] })}
          onDirtyChange={setRoutingDirty}
        />}
      </SettingsDisclosure>

      <Card>
        <SectionTitle desc="使用已保存的每日总结路由发起一次请求。">测试 AI 连接</SectionTitle>
        <div className="settings-form">
          <div className="settings-field">
            <label htmlFor="ai-test-content">测试文本</label>
            <TextArea
              id="ai-test-content"
              value={testContent}
              onChange={event => {
                setTestContent(event.target.value);
                setTestResult("");
              }}
              placeholder="输入短文或填入样例"
              maxLength={12_000}
              aria-describedby="ai-test-description"
              className="h-28"
              disabled={loading}
            />
            <span id="ai-test-description">文本将发送给模型服务，请避开密码、令牌和客户资料。</span>
          </div>
          {overallDirty && <StatusBox tone="warn" message="请保存 AI 配置和路由后再测试。" />}
          {testResult && <StatusBox message={testResult} tone={tone} />}
          <div className="settings-form-actions">
            <SecondaryBtn onClick={() => { setTestContent(TEST_SAMPLE); setTestResult(""); }} disabled={loading}>填入样例</SecondaryBtn>
            <PrimaryBtn onClick={() => void test()} loading={loading} disabled={!testContent.trim() || overallDirty || !config}>
              {loading ? "请求中…" : "测试每日总结"}
            </PrimaryBtn>
          </div>
        </div>
      </Card>

      {config && <SettingsDisclosure title="默认生成参数">
        <dl className="settings-metrics">
          <div><dt>温度</dt><dd>{config.temperature}</dd></div>
          <div><dt>输出上限</dt><dd>{config.max_tokens ? `${config.max_tokens} tokens` : "不设上限"}</dd></div>
          <div><dt>超时</dt><dd>{config.timeout_secs} 秒</dd></div>
          <div><dt>重试次数</dt><dd>{config.retries} 次</dd></div>
          <div><dt>请求最小间隔</dt><dd>{config.min_interval_ms} ms</dd></div>
        </dl>
      </SettingsDisclosure>}
      {dialog}
    </div>
  );
}

function ConfigField({
  id,
  label,
  description,
  className = "",
  children,
}: {
  id: string;
  label: string;
  description: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`settings-field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      <span id={`${id}-description`}>{description}</span>
    </div>
  );
}
