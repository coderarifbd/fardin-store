"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface SearchInputProps
  extends Omit<
    React.ComponentProps<"input">,
    "value" | "onChange" | "type"
  > {
  value: string;
  onValueChange: (value: string) => void;
  /** Optional debounced callback (fires after debounceMs of typing pause, or immediately on clear/Enter) */
  onDebouncedChange?: (value: string) => void;
  debounceMs?: number;
  /** Optional small trailing icon with native tooltip (e.g., barcode scan hint) */
  hintIcon?: React.ReactNode;
  hintTooltip?: string;
  containerClassName?: string;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    {
      value,
      onValueChange,
      onDebouncedChange,
      debounceMs = 250,
      hintIcon,
      hintTooltip,
      containerClassName,
      className,
      onKeyDown,
      placeholder,
      disabled,
      ...rest
    },
    ref,
  ) {
    const timerRef = React.useRef<number | null>(null);
    const latestDebouncedRef = React.useRef(onDebouncedChange);
    React.useEffect(() => {
      latestDebouncedRef.current = onDebouncedChange;
    }, [onDebouncedChange]);

    React.useEffect(() => {
      return () => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
      };
    }, []);

    const scheduleDebounced = (nextVal: string) => {
      if (!latestDebouncedRef.current) return;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        latestDebouncedRef.current?.(nextVal);
      }, debounceMs);
    };

    const flushImmediate = (nextVal: string) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      latestDebouncedRef.current?.(nextVal);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value;
      onValueChange(next);
      scheduleDebounced(next);
    };

    const handleClear = () => {
      onValueChange("");
      flushImmediate("");
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" && latestDebouncedRef.current) {
        flushImmediate(value);
      }
      onKeyDown?.(e);
    };

    const hasClear = value.length > 0 && !disabled;
    const hasHint = Boolean(hintIcon);
    const rightPad =
      hasClear && hasHint
        ? "pr-16"
        : hasClear || hasHint
          ? "pr-9"
          : "pr-3";

    return (
      <div className={cn("relative flex items-center", containerClassName)}>
        <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <Input
          ref={ref}
          type="text"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          className={cn(
            "h-11 pl-9 text-base font-normal placeholder:font-normal placeholder:text-muted-foreground md:h-9 md:text-sm",
            rightPad,
            className,
          )}
          {...rest}
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {hasClear && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="খোঁজা মুছুন"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
          {hasHint && (
            <span
              title={hintTooltip}
              aria-label={hintTooltip}
              className="flex size-7 items-center justify-center text-muted-foreground"
            >
              {hintIcon}
            </span>
          )}
        </div>
      </div>
    );
  },
);
