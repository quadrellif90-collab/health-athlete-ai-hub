import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { buildSearchSources, searchGlobal } from './global-search.mjs';

type Any = Record<string, any>;

/** Icona a linea della ricerca, coerente con la barra in basso. */
export function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  );
}

/** Paletta di ricerca globale: solo dati già caricati, nessuna nuova chiamata. */
export function SearchPalette({ state, onClose, onSelect }: { state: Any; onClose: () => void; onSelect: (result: Any) => void }) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  if (previousFocusRef.current === null) {
    previousFocusRef.current = (document.activeElement as HTMLElement | null) || null;
  }
  const sources = useMemo(() => buildSearchSources(state), [state]);
  const groups = useMemo(() => searchGlobal(query, sources), [query, sources]);
  const indexedGroups = useMemo(() => {
    let index = 0;
    return groups.map((group: Any) => ({
      ...group,
      entries: group.items.map((item: Any) => ({ item, index: index++ }))
    }));
  }, [groups]);
  const flat = useMemo(() => indexedGroups.flatMap((group: Any) => group.entries.map((entry: Any) => entry.item)), [indexedGroups]);

  useEffect(() => {
    const focusInput = () => inputRef.current?.focus();
    focusInput();
    const timer = window.setTimeout(focusInput, 0);
    return () => {
      window.clearTimeout(timer);
      const previous = previousFocusRef.current;
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) previous.focus();
    };
  }, []);

  useEffect(() => {
    setActiveIndex((index) => (flat.length ? Math.min(index, flat.length - 1) : 0));
  }, [flat.length]);

  useEffect(() => {
    const container = resultsRef.current;
    const option = document.getElementById(`search-option-${activeIndex}`);
    if (!container || !option) return;
    const box = option.getBoundingClientRect();
    const list = container.getBoundingClientRect();
    if (box.top < list.top) container.scrollTop += box.top - list.top - 8;
    else if (box.bottom > list.bottom) container.scrollTop += box.bottom - list.bottom + 8;
  }, [activeIndex, query, indexedGroups]);

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!flat.length) return;
      setActiveIndex((index) => (index + 1) % flat.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!flat.length) return;
      setActiveIndex((index) => (index - 1 + flat.length) % flat.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = flat[activeIndex];
      if (item) onSelect(item);
    }
  }

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = [inputRef.current, closeRef.current].filter(Boolean) as HTMLElement[];
    if (!focusables.length) return;
    const current = document.activeElement as HTMLElement | null;
    const currentIndex = current ? focusables.indexOf(current) : -1;
    const nextIndex = event.shiftKey
      ? (currentIndex <= 0 ? focusables.length - 1 : currentIndex - 1)
      : (currentIndex + 1 >= focusables.length ? 0 : currentIndex + 1);
    event.preventDefault();
    focusables[nextIndex]?.focus();
  }

  function handleQuery(value: string) {
    setQuery(value);
    setActiveIndex(0);
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }

  const activeItem = flat[activeIndex] || null;

  return (
    <div className="search-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="search-palette" role="dialog" aria-modal="true" aria-label="Ricerca globale" onKeyDown={handleDialogKeyDown}>
        <div className="search-palette-head">
          <SearchIcon />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="global-search-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `search-option-${activeIndex}` : undefined}
            aria-label="Cerca sezioni, azioni e dati caricati"
            placeholder="Cerca sezioni, azioni, allenamenti, ricette, attività, alimenti…"
            value={query}
            onChange={(event) => handleQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
          <button ref={closeRef} type="button" className="search-palette-close" onClick={onClose} aria-label="Chiudi ricerca">Esc</button>
        </div>
        <div className="search-palette-results" id="global-search-listbox" role="listbox" aria-label="Risultati ricerca" ref={resultsRef}>
          {indexedGroups.length ? indexedGroups.map((group: Any) => (
            <div className="search-group" role="group" aria-labelledby={`search-group-${group.id}`} key={group.id}>
              <div className="search-group-label" id={`search-group-${group.id}`}>{group.label}</div>
              {group.entries.map(({ item, index }: Any) => (
                <button
                  key={item.uid}
                  id={`search-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={activeIndex === index}
                  tabIndex={-1}
                  className={`search-option${activeIndex === index ? ' active' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => onSelect(item)}
                >
                  <strong>{item.label}</strong>
                  {item.meta ? <span>{item.meta}</span> : null}
                </button>
              ))}
            </div>
          )) : <p className="search-empty" role="status">Nessun risultato per «{query.trim()}».</p>}
        </div>
        <p className="search-palette-hint">Frecce per navigare · Invio per aprire · Esc per chiudere</p>
      </div>
    </div>
  );
}
