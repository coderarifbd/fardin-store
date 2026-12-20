"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import type { VariantProps } from "class-variance-authority";
import { Button, type buttonVariants } from "@/components/ui/button";

export interface LinkButtonProps
  extends Omit<ComponentProps<typeof Button>, "render" | "nativeButton">,
    VariantProps<typeof buttonVariants> {
  href: ComponentProps<typeof Link>["href"];
  prefetch?: ComponentProps<typeof Link>["prefetch"];
  replace?: ComponentProps<typeof Link>["replace"];
  scroll?: ComponentProps<typeof Link>["scroll"];
}

export function LinkButton({
  href,
  prefetch,
  replace,
  scroll,
  variant = "default",
  size = "default",
  ...props
}: LinkButtonProps) {
  return (
    <Button
      variant={variant}
      size={size}
      nativeButton={false}
      render={
        <Link
          href={href}
          prefetch={prefetch}
          replace={replace}
          scroll={scroll}
        />
      }
      {...props}
    />
  );
}
