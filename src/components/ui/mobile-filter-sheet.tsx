"use client";

import * as React from "react";
import { SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { toBanglaDigits } from "@/lib/money";

interface MobileFilterSheetProps {
  activeCount?: number;
  title?: string;
  description?: string;
  onReset?: () => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * On desktop (md+): renders filter controls inline.
 * On mobile (< md): collapses filters behind a "ফিল্টার" button opening a bottom Sheet
 * while keeping the search input visible outside.
 */
export function MobileFilterSheet({
  activeCount = 0,
  title = "ফিল্টার",
  description = "তালিকা ফিল্টার করুন",
  onReset,
  children,
  className,
}: MobileFilterSheetProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      {/* Desktop inline filters */}
      <div
        className={cn(
          "hidden flex-wrap items-center gap-2 md:flex",
          className,
        )}
      >
        {children}
      </div>

      {/* Mobile filter trigger + bottom Sheet */}
      <div className="md:hidden">
        <Button
          type="button"
          variant="outline"
          className="h-10 shrink-0 gap-1.5 px-3"
          onClick={() => setOpen(true)}
        >
          <SlidersHorizontal className="size-4" />
          <span>ফিল্টার</span>
          {activeCount > 0 && (
            <Badge
              variant="secondary"
              className="h-5 min-w-5 justify-center px-1 text-[11px]"
            >
              {toBanglaDigits(String(activeCount))}
            </Badge>
          )}
        </Button>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] overflow-y-auto rounded-t-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]"
          >
            <SheetHeader className="text-left">
              <SheetTitle>{title}</SheetTitle>
              <SheetDescription>{description}</SheetDescription>
            </SheetHeader>

            <div className="space-y-3 px-4 py-2">{children}</div>

            <SheetFooter className="flex-row gap-2 px-4 pt-2">
              {onReset && activeCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 flex-1"
                  onClick={() => {
                    onReset();
                    setOpen(false);
                  }}
                >
                  রিসেট
                </Button>
              )}
              <Button
                type="button"
                className="h-11 flex-1"
                onClick={() => setOpen(false)}
              >
                সম্পন্ন
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
