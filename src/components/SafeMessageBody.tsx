import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";

interface MessageSegment {
  type: "text" | "code" | "think";
  lang?: string;
  content: string;
}

/** Splits `<think>...</think>` reasoning blocks and fenced ``` code blocks safely as plain text. */
function parseMessageSegments(content: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const tokenRegex =
    /<think>([\s\S]*?)(?:<\/think>|$)|```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      const before = content
        .slice(lastIndex, match.index)
        .replace(/<\/?think>/g, "");
      if (before.trim().length > 0) {
        segments.push({ type: "text", content: before.trim() });
      }
    }
    if (match[1] !== undefined) {
      const cleanedThink = match[1].replace(/<\/?think>/g, "").trim();
      if (cleanedThink.length > 0) {
        segments.push({
          type: "think",
          content: cleanedThink,
        });
      }
    } else {
      segments.push({
        type: "code",
        lang: match[2] || "code",
        content: (match[3] ?? "").replace(/\n$/, ""),
      });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < content.length) {
    const rest = content.slice(lastIndex).replace(/<\/?think>/g, "");
    if (rest.trim().length > 0) {
      segments.push({ type: "text", content: rest.trim() });
    }
  }
  return segments.length > 0 ? segments : [{ type: "text", content }];
}

function formatLatexMath(raw: string): string {
  return raw
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1 / $2)")
    .replace(/\\sqrt\{([^}]+)\}/g, "√($1)")
    .replace(/\\times\b/g, "×")
    .replace(/\\cdot\b/g, "·")
    .replace(/\\div\b/g, "÷")
    .replace(/\\pm\b/g, "±")
    .replace(/\\leq?\b/g, "≤")
    .replace(/\\geq?\b/g, "≥")
    .replace(/\\neq?\b/g, "≠")
    .replace(/\\approx\b/g, "≈")
    .replace(/\\infty\b/g, "∞")
    .replace(/\\pi\b/g, "π")
    .replace(/\\left|\\right/g, "")
    .trim();
}

/** Renders safe inline Markdown (**bold**, *italic*, `code`, and $LaTeX$ math) as React nodes (zero raw HTML). */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const inlineRegex =
    /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\*\*([^*\n]+?)\*\*|`([^`\n]+?)`|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = inlineRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      nodes.push(
        <span
          key={key++}
          className="my-1 block rounded bg-[var(--bg-sidebar)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
        >
          {formatLatexMath(match[1])}
        </span>,
      );
    } else if (match[2] !== undefined) {
      nodes.push(
        <span
          key={key++}
          className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[0.92em] text-[var(--text-primary)]"
        >
          {formatLatexMath(match[2])}
        </span>,
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        <strong
          key={key++}
          className="font-semibold text-[var(--text-primary)]"
        >
          {match[3]}
        </strong>,
      );
    } else if (match[4] !== undefined) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--accent-primary)]"
        >
          {match[4]}
        </code>,
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <em key={key++} className="italic">
          {match[5]}
        </em>,
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function SafeMessageBody({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  const { t } = useTranslation();
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [showThinking, setShowThinking] = useState(false);

  if (content.trim().length === 0) {
    if (isStreaming) {
      return (
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-primary)]" />
          <span>{t("pages.playground.thinkingInProgress")}</span>
        </span>
      );
    }
    return null;
  }

  const segments = parseMessageSegments(content);
  const thinkSegments = segments.filter((s) => s.type === "think");
  const answerSegments = segments.filter((s) => s.type !== "think");
  const hasFinalAnswer = answerSegments.some(
    (s) => s.content.trim().length > 0,
  );
  const combinedThinking = thinkSegments.map((s) => s.content).join("\n\n");

  return (
    <div className="space-y-2.5">
      {/* Direct final answer always comes first */}
      {hasFinalAnswer ? (
        answerSegments.map((seg, idx) =>
          seg.type === "code" ? (
            <div
              key={idx}
              className="overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                <span>{seg.lang}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(seg.content);
                    setCopiedIdx(idx);
                    window.setTimeout(() => setCopiedIdx(null), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {copiedIdx === idx ? (
                    <>
                      <Check className="h-3 w-3 text-[var(--accent-primary)]" />
                      <span>{t("actions.copied")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>{t("actions.copy")}</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                <code>{seg.content}</code>
              </pre>
            </div>
          ) : (
            <p key={idx} className="whitespace-pre-wrap leading-relaxed">
              {renderInlineMarkdown(seg.content)}
            </p>
          ),
        )
      ) : isStreaming ? (
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-primary)]" />
          <span>{t("pages.playground.thinkingInProgress")}</span>
        </span>
      ) : combinedThinking.length > 0 ? (
        <p className="whitespace-pre-wrap leading-relaxed">
          {combinedThinking}
        </p>
      ) : null}

      {/* Optional collapsible reasoning toggle (only when separate final answer exists) */}
      {hasFinalAnswer && combinedThinking.length > 0 ? (
        <div className="space-y-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => setShowThinking((prev) => !prev)}
            className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            {showThinking
              ? t("pages.playground.hideThinking")
              : t("pages.playground.showThinking")}
          </button>
          {showThinking ? (
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-2 text-xs text-[var(--text-muted)]">
              <p className="whitespace-pre-wrap leading-relaxed">
                {combinedThinking}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
