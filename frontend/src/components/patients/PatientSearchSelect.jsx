import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import api from '../../api/axios';
import { cn } from '../../lib/utils';
import { formatPhone } from '../../lib/format';
import { Avatar } from '../ui/Avatar';
import { Skeleton } from '../ui/Feedback';

// Search-as-you-type patient combobox (searches nom/prenom/CIN/telephone
// via GET /patients?search=). Keyboard: ↑/↓ + Entrée + Échap.
export function PatientSearchSelect({ value, onChange, label = 'Patient', placeholder = 'Rechercher un patient (nom, CIN, téléphone)…', required = false }) {
  const listId = useId();
  const inputRef = useRef(null);
  const containerRef = useRef(null);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const onClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const { data, isFetching } = useQuery({
    queryKey: ['patients', 'search-select', debounced],
    queryFn: async () => (await api.get('/patients', { params: { search: debounced, page: 1, limit: 8 } })).data.data,
    enabled: debounced.length >= 1,
  });
  const results = data?.patients ?? [];

  useEffect(() => {
    setActiveIndex(0);
  }, [results.length, debounced]);

  const selectPatient = (patient) => {
    onChange?.(patient);
    setOpen(false);
    setQuery('');
  };

  const clear = () => {
    onChange?.(null);
    setQuery('');
    inputRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && results[activeIndex]) selectPatient(results[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  if (value) {
    const fullName = `${value.prenom ?? ''} ${value.nom ?? ''}`.trim();
    return (
      <div>
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">{label}</span>
        <div className="flex h-10 items-center gap-3 rounded-control border border-line bg-surface px-3 shadow-card">
          <Avatar name={fullName} size="sm" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium leading-4 text-ink">{fullName}</p>
            <p className="truncate text-[11px] leading-3 tabular-nums text-inkmuted">
              {value.cin ? `CIN ${value.cin} · ` : ''}{formatPhone(value.telephone)}
            </p>
          </div>
          <button
            type="button"
            onClick={clear}
            aria-label="Changer de patient"
            className="rounded-control p-1.5 text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={listId} className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">
        {label}
        {required ? <span className="ml-0.5 text-danger" aria-hidden="true"> *</span> : null}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-inkmuted" strokeWidth={1.75} aria-hidden="true" />
        <input
          ref={inputRef}
          id={listId}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${listId}-listbox`}
          aria-activedescendant={open && results[activeIndex] ? `${listId}-option-${results[activeIndex].id}` : undefined}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="h-10 w-full rounded-control border border-line bg-surface pl-9 pr-3 text-sm text-ink shadow-[inset_0_1px_2px_rgba(16,35,31,0.03)] placeholder:text-inkmuted transition-colors duration-150 ease-out hover:border-ink/25"
        />
      </div>
      {open && debounced.length >= 1 ? (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-card border border-line bg-surface shadow-pop">
          {isFetching ? (
            <div className="space-y-2 p-3"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
          ) : results.length === 0 ? (
            <p className="px-4 py-5 text-center text-sm text-inkmuted">Aucun patient trouvé pour « {debounced} ».</p>
          ) : (
            <ul id={`${listId}-listbox`} role="listbox" aria-label="Résultats patients" className="max-h-64 overflow-y-auto p-1.5 nice-scroll">
              {results.map((patient, index) => {
                const fullName = `${patient.prenom} ${patient.nom}`;
                return (
                  <li key={patient.id}>
                    <button
                      type="button"
                      id={`${listId}-option-${patient.id}`}
                      role="option"
                      aria-selected={index === activeIndex}
                      onMouseDown={(e) => { e.preventDefault(); selectPatient(patient); }}
                      onMouseEnter={() => setActiveIndex(index)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-left transition-colors duration-150 ease-out',
                        index === activeIndex ? 'bg-primary-soft' : 'hover:bg-surfacemuted'
                      )}
                    >
                      <Avatar name={fullName} size="sm" />
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-sm font-medium text-ink">{fullName}</span>
                        <span className="block truncate text-xs tabular-nums text-inkmuted">
                          {patient.cin ? `${patient.cin} · ` : ''}{formatPhone(patient.telephone)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
