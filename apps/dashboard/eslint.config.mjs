import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Ban direct useEffect usage. Use useMountEffect from src/hooks/use-mount-effect
// for genuine mount-time external sync. For everything else, see AGENTS.md:
// derive state, use a query lib, put actions in handlers, reset with `key`.
const NO_USE_EFFECT_MESSAGE =
  "Direct useEffect is banned. Use useMountEffect from @/hooks/use-mount-effect for mount-only external sync, or derive state / handle events directly. See AGENTS.md.";

const noUseEffectRule = {
  rules: {
    "no-restricted-syntax": [
      "warn",
      {
        selector: "CallExpression[callee.name='useEffect']",
        message: NO_USE_EFFECT_MESSAGE,
      },
      {
        selector:
          "CallExpression[callee.type='MemberExpression'][callee.property.name='useEffect']",
        message: NO_USE_EFFECT_MESSAGE,
      },
    ],
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    files: ["src/**/*.{ts,tsx}"],
    ...noUseEffectRule,
  },
  {
    // The one place direct useEffect is allowed.
    files: ["src/hooks/use-mount-effect.ts"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
]);

export default eslintConfig;
