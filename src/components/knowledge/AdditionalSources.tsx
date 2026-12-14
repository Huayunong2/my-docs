import { useQuery } from "@tanstack/react-query";
import * as api from "../../lib/api";
import SourceButton from "../SourceButton";
import { InlineError } from "../ui/Feedback";

export default function AdditionalSources({ card }: { card: api.KnowledgeCard }) {
  const sources = useQuery({
    queryKey: ["knowledgeSources", card.id, card.updated_at],
    queryFn: ({ signal }) => api.getKnowledgeSources(card.id, { signal }),
    staleTime: 60_000,
  });
  const additional = sources.data?.filter(source => !(
    source.article_id === card.source_article_id && source.review_id === card.source_review_id &&
    source.date === card.source_date && source.excerpt === card.source_excerpt
  ));
  if (sources.isPending) return <div role="status">正在读取其他来源…</div>;
  if (!additional?.length && !sources.isError) return null;
  return <div className="kl-additional-sources">
    {sources.isError && <InlineError
      message={sources.data ? "其他来源刷新失败，当前显示上次读取的结果。" : "其他来源暂时无法读取。"}
      retrying={sources.isFetching} onRetry={() => void sources.refetch()} />}
    {!!additional?.length && <h3>其他来源 · {additional.length}</h3>}
    {additional?.map((source, index) => (
      <section key={index}>
        <div>
          <span>{source.review_id ? "周期回顾" : source.article_id || source.date ? "今日记录" : "补充资料"} {source.date}</span>
          <SourceButton source={source} returnLabel="返回知识条目" />
        </div>
        {source.excerpt && <blockquote>{source.excerpt}</blockquote>}
      </section>
    ))}
  </div>;
}
