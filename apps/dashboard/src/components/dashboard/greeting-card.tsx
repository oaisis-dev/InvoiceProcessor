"use client";

import { ClipboardCheck, Loader2 } from "lucide-react";
import { motion } from "motion/react";

interface GreetingCardProps {
  userName: string;
  pendingCount: number;
  processingCount: number;
}

export function GreetingCard({
  userName,
  pendingCount,
  processingCount,
}: GreetingCardProps) {
  const firstName = userName.split(" ")[0];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="glass-tinted relative overflow-hidden p-6"
    >
      {/* Decorative gradient orb */}
      <div
        className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full opacity-20"
        style={{
          background:
            "radial-gradient(circle, var(--greeting-accent) 0%, transparent 70%)",
        }}
        aria-hidden="true"
      />

      <div className="relative flex items-center justify-between">
        <div className="flex items-center gap-4">
          {/* Avatar circle */}
          <div className="flex size-12 items-center justify-center rounded-full bg-[var(--greeting-accent)]/15 text-[18px] font-semibold text-[var(--greeting-accent)]">
            {firstName.charAt(0).toUpperCase()}
          </div>
          <div>
            <h2 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
              Hello {firstName}
            </h2>
            <p className="mt-0.5 text-[14px] text-[var(--text-secondary)]">
              {pendingCount > 0
                ? `${pendingCount} invoice${pendingCount !== 1 ? "s" : ""} waiting for review`
                : "All caught up — no invoices to review"}
            </p>
          </div>
        </div>

        {/* Quick stat pills */}
        <div className="hidden items-center gap-3 sm:flex">
          <QuickStat
            icon={<ClipboardCheck className="size-4" />}
            label="To Review"
            value={pendingCount}
            color="var(--warning)"
          />
          <QuickStat
            icon={<Loader2 className="size-4" />}
            label="Processing"
            value={processingCount}
            color="var(--primary)"
          />
        </div>
      </div>
    </motion.div>
  );
}

function QuickStat({
  icon,
  label,
  value,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="flex items-center gap-2 rounded-[12px] bg-white/60 px-3 py-2 backdrop-blur-sm">
      <span style={{ color }} aria-hidden="true">
        {icon}
      </span>
      <div className="flex flex-col">
        <span className="text-[11px] text-[var(--text-secondary)]">{label}</span>
        <span className="text-[16px] font-semibold leading-tight text-[var(--text-primary)]">
          {value}
        </span>
      </div>
    </div>
  );
}
