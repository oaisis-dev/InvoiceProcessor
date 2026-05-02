"use client";

import { useRef, useState, type ReactNode } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";

type ScrollRevealProps = {
  children: ReactNode;
  delay?: number;
  className?: string;
};

export function ScrollReveal({
  children,
  delay = 0,
  className = "",
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useMountEffect(() => {
    const el = ref.current;
    if (!el) return;

    const reveal = () => {
      window.requestAnimationFrame(() => {
        window.setTimeout(() => setVisible(true), delay);
      });
    };

    // Already in viewport on mount — reveal without waiting for IO. Forces a
    // layout read so the initial opacity-0 paint settles before the class change,
    // otherwise the browser skips the CSS transition.
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      reveal();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          reveal();
          observer.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -80px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  });

  const classes = `scroll-reveal ${visible ? "scroll-reveal-visible" : ""} ${className}`.trim();

  return (
    <div ref={ref} className={classes}>
      {children}
    </div>
  );
}
