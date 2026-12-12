import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, RefreshCw } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "../../lib/api";
import { Button } from "../ui/button";
import { InlineError, LoadingState } from "../ui/Feedback";
import { Field } from "../ui/reading-surface";
import { Card, PrimaryBtn, SecondaryBtn, SectionTitle, StatusBox } from "./shared";

const defaults = { newCards: "20", batchSize: "20" };
const previewKey = ["reviewDuePreview"];

export default function ReviewSettingsPanel({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: api.reviewQueryKeys.settings,
    queryFn: api.getReviewSettings,
    staleTime: 5 * 60_000,
  });
  const preview = useQuery({
    queryKey: previewKey,
    queryFn: () => api.getDueReviewCards(1),
    staleTime: 60_000,
  });
  const [draft, setDraft] = useState<typeof defaults | null>(null);
  const [error, setError] = useState<{ field: keyof typeof defaults; message: string } | null>(null);
  const saved = settings.data
    ? { newCards: String(settings.data.new_cards_per_day), batchSize: String(settings.data.session_limit) }
    : defaults;
  const values = draft ?? saved;
  const dirty = Boolean(settings.data && (values.newCards !== saved.newCards || values.batchSize !== saved.batchSize));

  const mutation = useMutation({
    mutationFn: api.updateReviewSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(api.reviewQueryKeys.settings, next);
      void queryClient.invalidateQueries({ queryKey: ["dueCount"] });
      void queryClient.invalidateQueries({ queryKey: previewKey });
      setDraft(null);
    },
  });

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const update = (next: typeof defaults | null) => {
    mutation.reset();
    setError(null);
    setDraft(next);
  };

  const save = () => {
    if (!dirty || mutation.isPending) return;
    const newLimit = Number(values.newCards);
    const batchLimit = Number(values.batchSize);
    if (!values.newCards.trim() || !Number.isInteger(newLimit) || newLimit < 0 || newLimit > 100) {
      setError({ field: "newCards", message: "输入 0–100 的整数。" });
      document.getElementById("review-new-cards")?.focus();
      return;
    }
    if (!values.batchSize.trim() || !Number.isInteger(batchLimit) || batchLimit < 1 || batchLimit > 100) {
      setError({ field: "batchSize", message: "输入 1–100 的整数。" });
      document.getElementById("review-session-limit")?.focus();
      return;
    }
    setError(null);
    mutation.mutate({ new_cards_per_day: newLimit, session_limit: batchLimit });
  };

  const stats = preview.data?.stats;

  return (
    <div className="settings-panel-stack">
      <Card>
        <SectionTitle desc="保存后，下次加载复习队列时生效。">复习题量</SectionTitle>
        {settings.isError && <InlineError
          message={settings.data ? "暂时无法刷新复习计划，以下为上次读取的设置。" : "无法读取复习计划。"}
          onRetry={() => void settings.refetch()}
        />}
        {settings.isPending && <LoadingState label="正在读取复习计划" rows={2} />}
        {settings.data && (
          <form className="settings-form" noValidate onSubmit={event => { event.preventDefault(); save(); }}>
            <div className="settings-field-grid settings-review-fields">
              <Field
                id="review-new-cards"
                label="每日新题上限"
                aria-label="每日新题上限"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                value={values.newCards}
                onChange={event => update({ ...values, newCards: event.target.value })}
                disabled={mutation.isPending}
                aria-invalid={error?.field === "newCards"}
                aria-describedby="review-new-cards-hint"
                help={<span id="review-new-cards-hint">{error?.field === "newCards"
                  ? <span role="alert" className="text-[var(--ui-danger-text)]">{error.message}</span>
                  : "0–100 题。设为 0 时只复习到期题。"}</span>}
              />
              <Field
                id="review-session-limit"
                label="每轮加载题数"
                aria-label="每轮加载题数"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                step={1}
                value={values.batchSize}
                onChange={event => update({ ...values, batchSize: event.target.value })}
                disabled={mutation.isPending}
                aria-invalid={error?.field === "batchSize"}
                aria-describedby="review-session-limit-hint"
                help={<span id="review-session-limit-hint">{error?.field === "batchSize"
                  ? <span role="alert" className="text-[var(--ui-danger-text)]">{error.message}</span>
                  : "1–100 题。每轮结束后可继续加载。"}</span>}
              />
            </div>
            {mutation.error && <StatusBox tone="bad" message={api.getErrorMessage(mutation.error)} />}
            {mutation.isSuccess && <StatusBox tone="good" message="复习计划已保存。" />}
            <div className="settings-form-actions">
              <Button variant="ghost" onClick={() => update(defaults)} disabled={mutation.isPending || (values.newCards === defaults.newCards && values.batchSize === defaults.batchSize)}>
                填入默认值
              </Button>
              {dirty && <SecondaryBtn onClick={() => update(null)} disabled={mutation.isPending}>放弃修改</SecondaryBtn>}
              <PrimaryBtn type="submit" loading={mutation.isPending} disabled={!dirty}>{mutation.isPending ? "保存中…" : "保存复习计划"}</PrimaryBtn>
            </div>
          </form>
        )}
      </Card>
      <Card>
        <div className="settings-section-header">
          <SectionTitle desc="按已保存的复习计划计算。">今日复习队列</SectionTitle>
          <Button size="small" variant="ghost" disabled={preview.isFetching} onClick={() => void preview.refetch()}>
            <RefreshCw size={16} aria-hidden="true" className={preview.isFetching ? "animate-spin" : ""} />
            {preview.isFetching ? "读取中…" : "刷新队列"}
          </Button>
        </div>
        {preview.isError && <InlineError message={stats ? "刷新失败，以下为上次读取的队列。" : "暂时无法读取复习队列。"} onRetry={() => void preview.refetch()} />}
        {preview.isPending && <p className="settings-help" role="status">正在读取复习队列…</p>}
        {stats && <dl className="settings-metrics settings-queue">
          <div><dt>今日可复习</dt><dd>{stats.due}</dd></div>
          <div><dt>到期题</dt><dd>{stats.due_reviews}</dd></div>
          <div><dt>可加入新题</dt><dd>{stats.new_cards}</dd></div>
        </dl>}
        <div className="settings-note flex flex-wrap items-center justify-between gap-2">
          <p>FSRS 根据复习评分安排间隔，目标保持率为 90%。</p>
          {stats && stats.due > 0 && !dirty && (
            <Button asChild size="small"><Link to="/review">去复习 <ArrowRight size={15}/></Link></Button>
          )}
        </div>
      </Card>
    </div>
  );
}
