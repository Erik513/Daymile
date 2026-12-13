/** Which trip is open: the one chosen on this device, else the next one coming up, else the last. Pure; `today` is the planner day. */
export function tripToOpen(trips, chosenId, today) {
  if (!trips?.length) return undefined;
  const chosen = trips.find(({ id }) => id === chosenId);
  if (chosen) return chosen;
  // Without a known day (the planner is not loaded yet) no trip counts as coming.
  const coming = today ? trips.filter(({ end }) => end && end >= today).sort((a, b) => a.start.localeCompare(b.start)) : [];
  return coming[0] ?? trips.at(-1);
}
