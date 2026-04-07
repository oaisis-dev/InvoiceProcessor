import Link from "next/link";
import { CornerDownRight } from "lucide-react";

interface InlineAlertRowProps {
  type: "duplicate" | "fraud";
  message: string;
  linkText?: string;
  linkHref?: string;
}

export function InlineAlertRow({ type, message, linkText, linkHref }: InlineAlertRowProps) {
  const bgColor = type === "duplicate" ? "bg-amber-50/60" : "bg-red-50/60";
  const textColor = type === "duplicate" ? "text-amber-700" : "text-red-600";
  const iconColor = type === "duplicate" ? "text-amber-400" : "text-red-400";

  return (
    <tr>
      <td colSpan={9} className={`${bgColor} px-4 py-2.5`}>
        <div className="flex items-center gap-2 pl-8">
          <CornerDownRight className={`size-4 shrink-0 ${iconColor}`} />
          <p className={`text-sm ${textColor}`}>
            {message}
            {linkText && linkHref ? (
              <>
                <Link
                  href={linkHref}
                  className="font-medium underline underline-offset-2 hover:no-underline"
                >
                  {linkText}
                </Link>
                . Make sure you&apos;re not paying twice.
              </>
            ) : type === "duplicate" ? (
              ". Make sure you\u2019re not paying twice."
            ) : null}
          </p>
        </div>
      </td>
    </tr>
  );
}
