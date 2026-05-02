"use client";

import { Plus } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { useUploadModal } from "./upload-modal-context";
import type { VariantProps } from "class-variance-authority";

type ButtonProps = VariantProps<typeof buttonVariants>;

export function UploadInvoiceCTA({
  size = "sm",
  variant = "default",
  label = "Upload invoice",
  className,
}: {
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  label?: string;
  className?: string;
}) {
  const { open } = useUploadModal();
  return (
    <Button size={size} variant={variant} className={className} onClick={open}>
      <Plus className="size-3" strokeWidth={2.75} aria-hidden="true" />
      {label}
    </Button>
  );
}
