"use client";

import { useState } from "react";
import { Calendar, Plus, Upload, Mail } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { formatRelativeTime } from "@/lib/format";
import type { Invoice } from "@/types/database";

interface RightRailCalendarProps {
  recentUploads: Invoice[];
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function RightRailCalendar({ recentUploads }: RightRailCalendarProps) {
  const today = new Date();
  const [currentMonth] = useState(today);

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayDate = today.getDate();

  const monthName = currentMonth.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  // Dates that have uploads
  const uploadDates = new Set(
    recentUploads
      .filter((inv) => {
        const d = new Date(inv.uploaded_at);
        return d.getMonth() === month && d.getFullYear() === year;
      })
      .map((inv) => new Date(inv.uploaded_at).getDate())
  );

  return (
    <GlassCard className="p-4">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calendar className="size-4 text-[var(--primary)]" aria-hidden="true" />
          <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
            My Calendar
          </h3>
        </div>
        <button
          type="button"
          className="flex size-6 items-center justify-center rounded-full bg-[var(--primary)] text-white transition-colors hover:bg-[var(--primary)]/90"
          aria-label="Add event"
        >
          <Plus className="size-3" />
        </button>
      </div>

      {/* Mini calendar grid */}
      <div className="mb-4">
        <p className="mb-2 text-center text-[12px] font-medium text-[var(--text-secondary)]">
          {monthName}
        </p>
        <div className="grid grid-cols-7 gap-0.5 text-center">
          {DAYS.map((day) => (
            <span
              key={day}
              className="py-1 text-[10px] font-medium text-[var(--text-secondary)]"
            >
              {day}
            </span>
          ))}
          {/* Empty cells before first day */}
          {Array.from({ length: firstDay }).map((_, i) => (
            <span key={`empty-${i}`} />
          ))}
          {/* Day cells */}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const isToday = day === todayDate;
            const hasUpload = uploadDates.has(day);

            return (
              <span
                key={day}
                className={`relative flex size-7 items-center justify-center rounded-full text-[11px] ${
                  isToday
                    ? "bg-[var(--primary)] font-semibold text-white"
                    : "text-[var(--text-primary)]"
                }`}
              >
                {day}
                {hasUpload && !isToday && (
                  <span
                    className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-[var(--primary)]"
                    aria-hidden="true"
                  />
                )}
              </span>
            );
          })}
        </div>
      </div>

      {/* Recent uploads timeline */}
      <div className="border-t border-[var(--dashboard-hairline)] pt-3">
        <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Recent Uploads
        </h4>
        <div className="space-y-2">
          {recentUploads.slice(0, 4).map((invoice) => (
            <div key={invoice.id} className="flex items-center gap-2.5">
              <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--dashboard-panel-muted)]">
                {invoice.source === "email" ? (
                  <Mail className="size-3 text-[var(--primary)]" />
                ) : (
                  <Upload className="size-3 text-[var(--text-secondary)]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                  {invoice.invoice_number ?? invoice.original_filename}
                </p>
              </div>
              <span className="shrink-0 text-[10px] text-[var(--text-secondary)]">
                {formatRelativeTime(invoice.uploaded_at)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </GlassCard>
  );
}
