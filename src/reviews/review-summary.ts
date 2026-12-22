import type { ReviewSummaryDto } from './review.contracts.js';

type RatingCount = { rating: number; count: number };

// The average is rounded to one decimal, like everywhere a rating is shown.
export function summarize(counts: RatingCount[]): ReviewSummaryDto {
  const of = (rating: number) => counts.find((row) => row.rating === rating)?.count ?? 0;
  const distribution = { 1: of(1), 2: of(2), 3: of(3), 4: of(4), 5: of(5) };
  const total = counts.reduce((sum, row) => sum + row.count, 0);
  const stars = counts.reduce((sum, row) => sum + row.rating * row.count, 0);
  return {
    average: total === 0 ? null : Math.round((stars / total) * 10) / 10,
    total,
    distribution,
  };
}
