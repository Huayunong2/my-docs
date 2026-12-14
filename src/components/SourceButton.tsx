import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import * as api from "../lib/api";
import { articleDetailQuery } from "../lib/articleQueries";
import { reviewDocumentQuery } from "../lib/reviewQueries";
import ArticleDetail from "./ArticleDetail";
import ReviewSourceDetail from "./ReviewSourceDetail";
import { Button } from "./ui/button";
import { InlineError } from "./ui/Feedback";

// A reference opens in place, keeping the question or knowledge entry mounted.
export default function SourceButton({ source, returnLabel, onEdit, onOpenReview }: {
  source: api.KnowledgeSource;
  returnLabel: string;
  onEdit?: (date: string) => void;
  onOpenReview?: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { article_id, review_id, date, excerpt } = source;
  const available = Boolean(article_id || review_id || date);
  const query = useQuery({
    queryKey: review_id ? reviewDocumentQuery(review_id).queryKey
      : article_id ? articleDetailQuery(article_id).queryKey
      : ["sourceDocument", "article", api.getServerUrl(), "date", date],
    enabled: open && available,
    queryFn: async ({ signal }) => {
      if (review_id) return api.getReview(review_id, { signal });
      const record = article_id
        ? await api.getArticle(article_id, { signal })
        : await api.getTodayArticle(date, { signal });
      if (!record) throw new Error("找不到这条来源记录。");
      return record;
    },
    staleTime: 30_000,
    gcTime: 60_000,
  });
  if (!available) return null;
  const props = { highlight: excerpt, returnFocusRef: trigger, returnLabel, onClose: () => setOpen(false) };
  return <>
    <Button ref={trigger} variant="ghost" aria-haspopup="dialog"
      onClick={() => setOpen(!open)} aria-busy={open && query.isFetching}>
      <ExternalLink size={15} aria-hidden="true" />
      {open && query.isFetching ? "取消读取" : open && query.isError ? "收起来源" : "查看来源"}
    </Button>
    {open && query.isError && <InlineError
      message={api.getErrorMessage(query.error)} onRetry={() => void query.refetch()} retrying={query.isFetching} />}
    {open && query.isSuccess && !query.isFetching && ("kind" in query.data
      ? <ReviewSourceDetail {...props} review={query.data} onOpenReview={onOpenReview} />
      : <ArticleDetail {...props} article={query.data} onEdit={onEdit} />)}
  </>;
}
