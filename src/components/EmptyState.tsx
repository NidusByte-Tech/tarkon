import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  stageTag?: string;
  hideHeader?: boolean;
  action?: React.ReactNode;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  stageTag,
  hideHeader = false,
  action,
}: EmptyStateProps) {
  return (
    <section
      aria-label={title}
      className="flex flex-col items-start justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      {!hideHeader ? (
        <div className="mb-4 flex items-center gap-3">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          {stageTag ? (
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] px-3 py-1 font-mono text-xs font-medium text-[var(--accent-secondary)]">
              {stageTag}
            </span>
          ) : null}
        </div>
      ) : null}

      <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
        {title}
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
        {description}
      </p>

      {action ? <div className="mt-5">{action}</div> : null}
    </section>
  );
}
