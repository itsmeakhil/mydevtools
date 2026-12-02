import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import react from "eslint-plugin-react";
import jsxA11y from "eslint-plugin-jsx-a11y";

/**
 * Framework-neutral lint config.
 *
 * Replaces `eslint-config-next/*`, which bundled these same four plugins plus
 * the `@next/next/*` rules — and those only describe a server-rendered web app
 * (image optimization, script loading, font hosting), none of which applies to
 * an offline desktop build. The plugin versions are pinned to the ones
 * eslint-config-next pulled in, so the rule set this repo is measured against
 * does not move underneath it.
 *
 * jsx-a11y and react are here because dropping them with the preset would have
 * silently removed accessibility and JSX linting from a desktop app whose only
 * UI surface is this codebase.
 */
export default defineConfig([
  ...tseslint.configs.recommended,
  // `configs.flat.*` is the flat-config shape; `configs.recommended` is still
  // the legacy eslintrc one and ESLint 9 rejects its array-of-strings plugins.
  reactHooks.configs.flat['recommended-latest'],
  react.configs.flat.recommended,
  // NOT react.configs.flat['jsx-runtime']: besides turning off
  // react-in-jsx-scope (done below, as eslint-config-next did it), it sets
  // `jsxPragma: null`, which tells the TS parser JSX does not use `React` —
  // reporting every `import React from "react"` in this repo as unused, 25 of
  // them. Disabling the single rule gets the automatic-runtime behaviour
  // without that side effect.
  {
    // These four are the ones eslint-config-next switched off. Kept off so
    // restoring the plugin restores the coverage this repo had, rather than
    // adding a new policy with it — react/prop-types alone is 6 findings in a
    // codebase that types props with TypeScript.
    rules: {
      "react/jsx-no-target-blank": "off",
      "react/no-unknown-property": "off",
      "react/prop-types": "off",
      "react/react-in-jsx-scope": "off",
    },
  },
  // The full recommended set. eslint-config-next only enabled five of these
  // rules, so the rest went unchecked for the life of the app.
  jsxA11y.flatConfigs.recommended,
  {
    rules: {
      // Off deliberately. Every one of the 30 occurrences is a modal dialog or
      // an inline "new item" field — the user opened the dialog or clicked
      // "New folder", and focus belongs in the name field. The ARIA authoring
      // practices *require* focus to move into a modal; this rule exists for
      // autofocus on page load in a document, which this app does not have.
      // Removing them would cost every user an extra Tab, keyboard users most.
      "jsx-a11y/no-autofocus": "off",
    },
  },
  {
    // Design-system primitives are generic wrappers — `<h5 {...props}/>`,
    // `<a {...props}/>` — whose content always arrives from the caller. The
    // "must have content" rules only see the wrapper and always fire. The call
    // sites are still checked; these two files are not where the bug would be.
    files: ["src/components/ui/alert.tsx", "src/components/ui/pagination.tsx"],
    rules: {
      "jsx-a11y/heading-has-content": "off",
      "jsx-a11y/anchor-has-content": "off",
    },
  },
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
