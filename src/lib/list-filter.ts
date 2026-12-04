// The entry list's filter: the search text and the selected label chips.
export type ListFilter = {
  search: string;
  labels: string[];
};

// Why the vault locked: a timer (idle auto-lock, or the page staying hidden
// too long) or the user's own Lock button.
export type LockReason = "timer" | "manual";

export const EMPTY_LIST_FILTER: ListFilter = { search: "", labels: [] };

// The filter to put back on the next unlock. Only a timer lock keeps it: the
// user didn't choose to leave, so the next unlock picks up where they were.
// A manual lock starts clean. It is kept in memory only (never storage), so
// a reload or a new browser session never sees it.
export function filterToRestore(
  reason: LockReason,
  current: ListFilter,
): ListFilter | null {
  if (reason !== "timer") return null;
  if (current.search === "" && current.labels.length === 0) return null;
  return { search: current.search, labels: [...current.labels] };
}
