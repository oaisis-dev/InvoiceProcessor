import type React from "react";

export const Spark: React.FC<{ size?: number; color?: string }> = ({
  size = 120,
  color = "#c8d630",
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="6 22 44 44"
      fill={color}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M28,26c2,12,6,16,18,18-12,2-16,6-18,18-2-12-6-16-18-18,12-2,16-6,18-18Z" />
    </svg>
  );
};
