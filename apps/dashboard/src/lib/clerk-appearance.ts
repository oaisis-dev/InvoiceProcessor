import type { Appearance } from "@clerk/types";
import { dark } from "@clerk/themes";

/**
 * Clerk appearance config that matches the Invoice Intelligence liquid-glass
 * design system. Consumes the same CSS custom properties that the rest of
 * the app uses (--primary, --bg-card, --text-primary, etc.) so the Clerk UI
 * stays in sync with the dashboard theme automatically.
 *
 * Used by ClerkProvider in app/providers.tsx.
 */
export const getClerkAppearance = (theme: string | undefined): Appearance => {
  const isDark = theme === "dark";

  return {
    baseTheme: isDark ? dark : undefined,
    variables: {
      // ── Core palette — reads the same tokens the dashboard uses
      colorPrimary: "var(--primary)",
      colorBackground: "var(--bg-card)",
      colorText: "var(--text-primary)",
      colorTextSecondary: "var(--text-secondary)",
      colorInputBackground: "var(--bg-input)",
      colorInputText: "var(--text-primary)",
      colorNeutral: "var(--text-secondary)",
      colorDanger: "var(--error)",
      colorSuccess: "var(--success)",
      colorWarning: "var(--warning)",

      // ── Typography
      fontFamily: "var(--font-family)",
      fontSize: "14px",
      fontWeight: {
        normal: "400",
        medium: "500",
        semibold: "600",
        bold: "700",
      },

      // ── Radius — matches design token --radius-md
      borderRadius: "14px",

      // ── Spacing
      spacingUnit: "0.9rem",
    },

    elements: {
      // ── Card / modal containers
      rootBox: "font-[var(--font-family)]",
      card:
        "bg-[var(--bg-card)] border border-[var(--border-glass)] shadow-[var(--shadow-card)] rounded-[var(--radius-lg)] backdrop-blur-[var(--glass-blur)]",
      cardBox: "rounded-[var(--radius-lg)]",

      // ── Headers
      headerTitle:
        "text-[var(--text-primary)] font-semibold tracking-[0.07px]",
      headerSubtitle: "text-[var(--text-secondary)]",

      // ── Form inputs
      formFieldInput:
        "bg-[var(--bg-input)] border border-[var(--border-input)] text-[var(--text-primary)] rounded-[var(--radius-sm)] focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary-10)] transition-colors",
      formFieldLabel:
        "text-[var(--text-primary)] font-medium text-[13px]",
      formFieldHintText: "text-[var(--text-secondary)] text-xs",
      formFieldErrorText: "text-[var(--error)] text-xs",
      formFieldSuccessText: "text-[var(--success)] text-xs",

      // ── Primary action button
      formButtonPrimary:
        "bg-[var(--primary)] text-[var(--primary-foreground)] hover:bg-[var(--primary)]/90 rounded-[var(--radius-sm)] shadow-[var(--shadow-button)] font-medium transition-colors normal-case tracking-normal",

      // ── Secondary / social buttons
      socialButtonsBlockButton:
        "bg-[var(--bg-input)] border border-[var(--border-input)] text-[var(--text-primary)] hover:bg-[var(--bg-card)] rounded-[var(--radius-sm)] transition-colors",
      socialButtonsBlockButtonText: "text-[var(--text-primary)] font-medium",

      // ── Links
      footerActionLink:
        "text-[var(--primary)] hover:text-[var(--primary)]/80 font-medium",
      identityPreviewEditButton:
        "text-[var(--primary)] hover:text-[var(--primary)]/80",

      // ── Dividers
      dividerLine: "bg-[var(--border-glass)]",
      dividerText: "text-[var(--text-secondary)] text-xs",

      // ── UserButton (the avatar + dropdown shown in the header)
      userButtonBox: "rounded-full",
      userButtonTrigger:
        "rounded-full focus:shadow-[0_0_0_3px_var(--primary-10)] focus:outline-none",
      userButtonAvatarBox: "h-8 w-8 ring-1 ring-[var(--border-glass)]",
      userButtonPopoverCard:
        "bg-[var(--bg-card)] border border-[var(--border-glass)] shadow-[var(--shadow-glass-hover)] rounded-[var(--radius-lg)] backdrop-blur-[var(--glass-blur)]",
      userButtonPopoverMain: "bg-transparent",
      userButtonPopoverActionButton:
        "text-[var(--text-primary)] hover:bg-[var(--primary-05)] transition-colors",
      userButtonPopoverActionButtonText:
        "text-[var(--text-primary)] text-[13px]",
      userButtonPopoverActionButtonIcon: "text-[var(--text-secondary)]",
      userButtonPopoverFooter: "bg-transparent",
      userPreviewMainIdentifier:
        "text-[var(--text-primary)] font-semibold text-[14px]",
      userPreviewSecondaryIdentifier:
        "text-[var(--text-secondary)] text-[12px]",

      // ── UserProfile modal internals
      navbar: "bg-[var(--bg-page)] border-r border-[var(--border-glass)]",
      navbarButton:
        "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--primary-05)] rounded-[var(--radius-sm)]",
      navbarButtonActive:
        "text-[var(--text-primary)] bg-[var(--primary-10)] font-medium",
      profileSectionTitle: "text-[var(--text-primary)] font-semibold",
      profileSectionContent: "text-[var(--text-secondary)]",
      accordionTriggerButton:
        "text-[var(--text-primary)] hover:bg-[var(--primary-05)] rounded-[var(--radius-sm)]",

      // ── Badges (used for connected accounts, 2FA status, etc.)
      badge:
        "bg-[var(--primary-10)] text-[var(--primary)] border border-[var(--primary)]/20 rounded-full font-medium",

      // ── Avatar upload / preview
      avatarImageActionsUpload:
        "bg-[var(--primary)] text-[var(--primary-foreground)] rounded-[var(--radius-sm)]",
    },

    layout: {
      socialButtonsPlacement: "top",
      socialButtonsVariant: "blockButton",
      showOptionalFields: true,
      logoPlacement: "inside",
    },
  };
};
