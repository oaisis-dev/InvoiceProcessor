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
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#1a1a1a]">
            <Mail className="size-6 text-[#666]" />
          </div>
          <h3 className="text-sm font-semibold text-white">Get started with Email Inbox</h3>
          <p className="mt-1 max-w-sm text-sm text-[#666]">
            Connect your email account to automatically extract invoices from your inbox.
          </p>
          <div className="mt-4">
            <Link
              href="/settings/email-accounts"
              className="inline-flex items-center rounded-lg bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90 transition-colors"
            >
              Connect Email
            </Link>
          </div>
        </div>
      );

    case "connected-empty":
      return (
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#1a1a1a]">
            <Inbox className="size-6 text-[#666]" />
          </div>
          <h3 className="text-sm font-semibold text-white">No emails yet</h3>
          <p className="mt-1 max-w-sm text-sm text-[#666]">
            Your email is connected. Invoice emails will appear here as they arrive.
          </p>
        </div>
      );

    case "no-results":
      return (
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#1a1a1a]">
            <SearchX className="size-6 text-[#666]" />
          </div>
          <h3 className="text-sm font-semibold text-white">No results found</h3>
          <p className="mt-1 max-w-sm text-sm text-[#666]">
            Try adjusting your search or filters.
          </p>
          {onClearFilters && (
            <div className="mt-4">
              <button
                type="button"
                onClick={onClearFilters}
                className="inline-flex items-center rounded-lg border border-[#2a2a2a] px-4 py-2 text-sm font-medium text-[#999] hover:bg-[#1a1a1a] hover:text-white transition-colors"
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
          <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#1a1a1a]">
            <Inbox className="size-6 text-[#666]" />
          </div>
          <h3 className="text-sm font-semibold text-white">No other documents</h3>
          <p className="mt-1 max-w-sm text-sm text-[#666]">
            Documents that are not invoices will appear here.
          </p>
        </div>
      );
  }
}
