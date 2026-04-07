"use client";

import { Mail, Inbox, SearchX } from "lucide-react";
import Link from "next/link";

type EmptyVariant = "no-accounts" | "connected-empty" | "no-results" | "other-empty";

interface InboxEmptyProps {
  variant: EmptyVariant;
  onClearFilters?: () => void;
}

export function InboxEmpty({ variant, onClearFilters }: InboxEmptyProps) {
  switch (variant) {
    case "no-accounts":
      return (
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-muted">
            <Mail className="size-6 text-muted-foreground" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">Get started with Email Inbox</h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Connect your email account to automatically extract invoices from your inbox.
          </p>
          <div className="mt-4">
            <Link
              href="/settings/email-accounts"
              className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Connect Email
            </Link>
          </div>
        </div>
      );

    case "connected-empty":
      return (
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-muted">
            <Inbox className="size-6 text-muted-foreground" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No emails yet</h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Your email is connected. Invoice emails will appear here as they arrive.
          </p>
        </div>
      );

    case "no-results":
      return (
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-muted">
            <SearchX className="size-6 text-muted-foreground" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No results found</h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Try adjusting your search or filters.
          </p>
          {onClearFilters && (
            <div className="mt-4">
              <button
                type="button"
                onClick={onClearFilters}
                className="inline-flex items-center rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      );

    case "other-empty":
      return (
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-muted">
            <Inbox className="size-6 text-muted-foreground" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No other documents</h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Documents that are not invoices will appear here.
          </p>
        </div>
      );
  }
}
