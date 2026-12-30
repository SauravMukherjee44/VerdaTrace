// The dispatch lease belongs to the caller. Only the existing, owner-checked
// transition to needs_review can run inline. Final approval is always separate.
export async function deliverForReview(enqueue: () => Promise<unknown>, prepare: () => Promise<void>) {
  try {
    await enqueue();
  } catch {
    console.warn("Field queue unavailable. Preparing the saved report for review inline.");
    await prepare();
  }
}

// Leave the dispatch claim and the first worker retry time to finish.
export function fieldRecoveryDue(status: string, updatedAt: number, now = Date.now()) {
  return (status === "queued" || status === "running") && Number.isFinite(updatedAt) && now - updatedAt >= 60_000;
}
