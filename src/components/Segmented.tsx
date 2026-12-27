interface Props<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string; title?: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  /** Stretch to the full width. */
  fill?: boolean;
}

export function Segmented<T extends string>({ label, value, options, onChange, fill }: Props<T>) {
  return (
    <div className={`segmented ${fill ? 'w-full *:flex-1' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" title={o.title} disabled={o.disabled} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
