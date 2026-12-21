// Shared class strings for the app's pill-shaped controls, so pages do not drift apart.
// Controls are fully rounded and coloured from `src/styles/tokens.css`. The default height is
// 36px (`h-9`); `_SM` (32px) is for toolbars and card rows, `_XS` (28px) for dense inline rows.

const PILL_SHARED =
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const PILL_BASE = `${PILL_SHARED} h-9 px-4 text-xs`;
const PILL_SM = `${PILL_SHARED} h-8 px-3 text-xs`;
const PILL_XS = `${PILL_SHARED} h-7 px-2.5 text-[11px]`;

const PRIMARY_TONE =
  "border-transparent bg-[var(--accent-primary)] font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]";
const SECONDARY_TONE =
  "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]";
const DANGER_TONE =
  "border-[var(--status-error-fg)] bg-transparent font-medium text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]";

/** Main action of a card (save, export, download). */
export const BUTTON_PRIMARY = `${PILL_BASE} ${PRIMARY_TONE}`;
export const BUTTON_PRIMARY_SM = `${PILL_SM} ${PRIMARY_TONE}`;
export const BUTTON_PRIMARY_XS = `${PILL_XS} ${PRIMARY_TONE}`;

/** Neutral secondary action (reset, open link, refresh). */
export const BUTTON_SECONDARY = `${PILL_BASE} ${SECONDARY_TONE}`;
export const BUTTON_SECONDARY_SM = `${PILL_SM} ${SECONDARY_TONE}`;
export const BUTTON_SECONDARY_XS = `${PILL_XS} ${SECONDARY_TONE}`;

/** Secondary action that should still read as brand-coloured (restore, import). */
export const BUTTON_ACCENT_SOFT = `${PILL_BASE} border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)]`;

/** Destructive action (remove a stored secret, delete). */
export const BUTTON_DANGER = `${PILL_BASE} ${DANGER_TONE}`;
export const BUTTON_DANGER_SM = `${PILL_SM} ${DANGER_TONE}`;
export const BUTTON_DANGER_XS = `${PILL_XS} ${DANGER_TONE}`;

/** Low-priority highlighted link (support the project). */
export const BUTTON_WARM = `${PILL_BASE} border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] font-semibold text-[var(--status-warn-fg)] hover:opacity-90`;

/** Single-line text field matching the pill buttons. */
export const INPUT_PILL =
  "h-9 min-w-0 flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none";

/** On/off pill used with `role="switch"`; fixed width so the label change does not shift layout. */
export function togglePillClass(on: boolean): string {
  return `${PILL_BASE} min-w-[96px] font-medium ${
    on
      ? "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
      : "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
  }`;
}
