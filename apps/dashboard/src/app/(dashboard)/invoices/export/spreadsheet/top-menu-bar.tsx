"use client";

import { Menu, Grid2x2, Columns, Zap } from "lucide-react";

interface TopMenuBarProps {
  title: string;
}

const menuItems = ["File", "Edit", "View", "Tools", "Automations", "Help"];

export function TopMenuBar({ title }: TopMenuBarProps) {
  return (
    <div
      className="flex shrink-0 items-center border-b bg-white px-2"
      style={{ height: 36, borderColor: "#e5e7eb" }}
    >
      {/* Left side */}
      <div className="flex items-center gap-1.5">
        {/* Green square icon */}
        <div
          className="shrink-0 rounded-sm"
          style={{
            width: 16,
            height: 16,
            background: "linear-gradient(135deg, #0b6e4f, #14a67a)",
          }}
        />
        {/* Hamburger */}
        <button
          className="flex items-center justify-center rounded-sm hover:bg-[#f1f3f4]"
          style={{ width: 28, height: 28 }}
        >
          <Menu size={16} className="text-[#80868b]" />
        </button>
        {/* Document title */}
        <input
          type="text"
          readOnly
          value={title}
          className="border-none bg-transparent text-sm font-medium text-[#202124] outline-none"
          style={{ width: Math.max(180, title.length * 7.5) }}
        />
      </div>

      {/* Middle — menu text buttons */}
      <div className="ml-4 flex items-center">
        {menuItems.map((item) => (
          <button
            key={item}
            className="rounded-sm px-2 py-1 hover:bg-[#f1f3f4]"
            style={{ fontSize: 13, color: "#3c4043" }}
          >
            {item}
          </button>
        ))}
      </div>

      {/* Right side */}
      <div className="ml-auto flex items-center gap-1">
        <button
          className="flex items-center justify-center rounded-full hover:bg-[#f1f3f4]"
          style={{ width: 28, height: 28 }}
        >
          <Grid2x2 size={16} className="text-[#5f6368]" />
        </button>
        <button
          className="flex items-center justify-center rounded-full hover:bg-[#f1f3f4]"
          style={{ width: 28, height: 28 }}
        >
          <Columns size={16} className="text-[#5f6368]" />
        </button>
        <button
          className="flex items-center justify-center rounded-full hover:bg-[#f1f3f4]"
          style={{ width: 28, height: 28 }}
        >
          <Zap size={16} className="text-[#5f6368]" />
        </button>
        <button
          className="ml-1 rounded-sm px-2 py-1 hover:bg-[#f1f3f4]"
          style={{ fontSize: 13, color: "#3c4043" }}
        >
          Help &amp; Support &#9662;
        </button>
      </div>
    </div>
  );
}
