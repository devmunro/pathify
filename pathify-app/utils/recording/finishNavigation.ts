export async function finishAndOpenSummary(
  finish: () => Promise<{ hikeId: string } | null>,
  openSummary: (hikeId: string) => void
): Promise<boolean> {
  const completed = await finish();
  if (!completed) return false;
  openSummary(completed.hikeId);
  return true;
}
