import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

/**
 * Framework-neutral lint config.
 *
 * Replaces `eslint-config-next/*`, which bundled these same two plugins plus
 * the `@next/next/*` rules — and those only describe a server-rendered web app
 * (image optimization, script loading, font hosting), none of which applies to
 * an offline desktop build. The plugin versions are pinned to the ones
 * eslint-config-next pulled in, so the rule set this repo is measured against
 * does not move underneath it.
 */
export default defineConfig([
  ...tseslint.configs.recommended,
  // `configs.flat.*` is the flat-config shape; `configs.recommended` is still
  // the legacy eslintrc one and ESLint 9 rejects its array-of-strings plugins.
  reactHooks.configs.flat['recommended-latest'],
  globalIgnores(["out/**", "dist/**", "build/**", ".next/**", "next-env.d.ts"]),
  {
    // eslint-config-next shipped these two as warnings. Kept at that severity
    // so this swap does not turn ~134 pre-existing findings into build errors;
    // raising them is a cleanup with its own commit, not part of a tooling move.
    rules: {
      "@typescript-eslint/no-unused-vars": "warn",
      "@typescript-eslint/no-unused-expressions": "warn",
    },
  },
  // Liquid Glass: blur is a material, defined once (globals.css + components/ui,
  // shell). Feature code uses the .glass/.liquid classes, never raw backdrop-*.
  {
    files: ["src/**/*.tsx"],
    ignores: ["src/components/ui/**", "src/components/shell/**", "src/components/sidebar/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/backdrop-(blur|filter|saturate)/]",
          message: "Use the .glass / .liquid material classes instead of backdrop-* (see DESIGN.md).",
        },
        {
          selector: "TemplateElement[value.raw=/backdrop-(blur|filter|saturate)/]",
          message: "Use the .glass / .liquid material classes instead of backdrop-* (see DESIGN.md).",
        },
      ],
    },
  },
]);
