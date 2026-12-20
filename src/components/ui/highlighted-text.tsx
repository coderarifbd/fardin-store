"use client";

import { getHighlightSegments } from "@/lib/search-utils";

interface HighlightedTextProps {
  text: string;
  query: string;
  className?: string;
}

export function HighlightedText({
  text,
  query,
  className,
}: HighlightedTextProps) {
  const segments = getHighlightSegments(text, query);
  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            className="rounded-xs bg-amber-200/80 px-0.5 text-inherit dark:bg-amber-500/40"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </span>
  );
}
