// Only preparation is automatic. Human review can take days, so a tab must
// stop querying once the report reaches the review gate.
export function fieldPollDelay(status: string, attempt: number) {
  if (status !== "queued" && status !== "running") return null;
  // One initial request and at most eight follow-ups, including network retries.
  if (attempt >= 8) return null;
  return Math.min(2_000 * 2 ** attempt, 30_000);
}

export function watchlistDelay(nextCheckAt?: string, now = Date.now()) {
  const next = Date.parse(nextCheckAt ?? "");
  // Give the six-hour satellite check a minute to publish. If delayed, back off.
  return next > now ? Math.min(next - now, 6 * 60 * 60_000) + 60_000 : 30 * 60_000;
}
