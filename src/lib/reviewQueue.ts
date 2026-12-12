import type { DueReviewStats, ReviewCard, ReviewGrade } from "./api";

// Selecting a question only promotes that item. The server order of the rest stays intact.
export function startWith(cards: ReviewCard[], first: ReviewCard) {
  return first === cards[0] ? cards : [first, ...cards.filter(card => card.id !== first.id)];
}

export function afterGrade(
  cards: ReviewCard[], stats: DueReviewStats, grade: ReviewGrade, updated: ReviewCard,
) {
  const [current, ...remaining] = cards;
  const repeat = grade === "again";
  const isNew = !current.next_review_at;
  if (repeat) remaining.push(updated);
  return {
    cards: remaining,
    stats: {
      ...stats,
      due: Math.max(0, stats.due - Number(!repeat)),
      // A first attempt consumes the new-question slot even when it comes back today.
      due_reviews: Math.max(0, stats.due_reviews - Number(!isNew) + Number(repeat)),
      new_cards: Math.max(0, stats.new_cards - Number(isNew)),
      reviewed_today: stats.reviewed_today + Number(current.last_reviewed_at !== updated.last_reviewed_at),
    },
  };
}
