import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '../../lib/utils';

// Controlled search input with 300 ms debounce before calling onChange.
export function SearchInput({ id, value = '', onChange, placeholder = 'Rechercher…', className, label }) {
  const [local, setLocal] = useState(value);

  useEffect(() => {
    setLocal(value ?? '');
  }, [value]);

  useEffect(() => {
    if (local === (value ?? '')) return;
    const t = setTimeout(() => onChange?.(local), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local]);

  return (
    <div className={cn('relative', className)}>
      {id ? null : (
        <label className="sr-only">{label ?? placeholder}</label>
      )}
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-inkmuted"
        aria-hidden="true"
      />
      <input
        id={id}
        type="search"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        placeholder={placeholder}
        aria-label={id ? undefined : (label ?? placeholder)}
        className="h-10 w-full rounded-control border border-line bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-inkmuted transition-colors duration-150 ease-out hover:border-ink/25 focus:border-primary"
      />
    </div>
  );
}
