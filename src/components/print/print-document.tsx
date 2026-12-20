"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PrintDocumentSize = "a4" | "80mm";

interface PrintDocumentProps {
  size: PrintDocumentSize;
  /** Render only when printing (hidden on screen). Defaults to false (white-paper preview on screen). */
  printOnly?: boolean;
  className?: string;
  children: ReactNode;
}

export function PrintDocument({
  size,
  printOnly = false,
  className,
  children,
}: PrintDocumentProps) {
  const pageRule =
    size === "80mm"
      ? "@media print { @page { size: 80mm auto; margin: 0; } }"
      : "@media print { @page { size: A4; margin: 0; } }";

  return (
    <>
      <style>{pageRule}</style>
      <div
        data-print-size={size}
        className={cn(
          "print-document mx-auto bg-white text-black border border-border/80 rounded-lg shadow-sm",
          size === "a4"
            ? "w-full max-w-[210mm] p-4 sm:p-8"
            : "w-full max-w-[80mm] p-3",
          printOnly && "hidden print:block",
          className,
        )}
      >
        {children}
      </div>
    </>
  );
}
