// src/review/page/useListFilters.js — search and filter choices per section.
// The search box updates at once; the list follows after a short pause, so
// typing stays quick with a few hundred exams.
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_FILTERS, loadFilters, saveFilters } from './filters';

const SEARCH_DELAY_MS = 200;

export const useListFilters = (page) => {
  const [all, setAll] = useState(loadFilters);
  const [draft, setDraft] = useState(null); // { page, text }: typed, not applied yet
  const filters = all[page] || DEFAULT_FILTERS;

  useEffect(() => { saveFilters(all); }, [all]);

  const change = useCallback((patch) => {
    if ('search' in patch) setDraft(null);
    setAll((prev) => (prev[page] ? { ...prev, [page]: { ...prev[page], ...patch } } : prev));
  }, [page]);

  useEffect(() => {
    if (!draft) return undefined;
    const timer = setTimeout(() => {
      setAll((prev) => ({ ...prev, [draft.page]: { ...prev[draft.page], search: draft.text } }));
      setDraft(null);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  return {
    filters,
    searchText: draft?.page === page ? draft.text : filters.search,
    typeSearch: useCallback((text) => setDraft({ page, text }), [page]),
    change,
    // Keeps the To review / Reviewed / All choice: it is a view, not a filter.
    clear: useCallback(() => change({ ...DEFAULT_FILTERS, status: filters.status }), [change, filters.status]),
  };
};
