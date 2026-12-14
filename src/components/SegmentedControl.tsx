export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  size?: "xs" | "sm" | "md";
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  size = "sm",
  className = "",
}: SegmentedControlProps<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );
  const count = Math.max(1, options.length);

  const heightClass =
    size === "xs"
      ? "h-7 text-[10px]"
      : size === "md"
        ? "h-9 text-xs"
        : "h-8 text-xs";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`relative inline-grid items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-0.5 ${heightClass} ${className}`}
      style={{
        gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
      }}
    >
      {/* Smooth sliding active thumb */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-full bg-[var(--accent-primary)] transition-transform duration-200 ease-out"
        style={{
          width: `calc((100% - 4px) / ${count})`,
          transform: `translateX(${activeIndex * 100}%)`,
          boxShadow: "var(--shadow-card)",
        }}
      />

      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 inline-flex h-full items-center justify-center truncate rounded-full px-3 font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
              active
                ? "font-semibold text-[var(--accent-primary-fg)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
