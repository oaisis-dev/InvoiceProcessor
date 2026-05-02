"use client";

import { useRef, useState } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";

export function CustomerStoryHeadline() {
  const ref = useRef<HTMLHeadingElement>(null);
  const [revealed, setRevealed] = useState(false);

  useMountEffect(() => {
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  });

  return (
    <h2 ref={ref} className="mt-5 text-ink">
      A 100+ location restaurant chain had a{" "}
      <span
        className={`impact-number ${revealed ? "impact-number-revealed" : ""}`}
      >
        $200K
      </span>{" "}
      monthly variance they couldn&rsquo;t close.
    </h2>
  );
}
