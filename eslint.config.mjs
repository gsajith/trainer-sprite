import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { files: ["*.config.mjs"], rules: { "import/no-anonymous-default-export": "off" } },
  {
    files: ["**/*.{test,check}.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name=/^(toMatchObject|objectContaining)$/] > .arguments Property > ObjectExpression[properties.length=0]",
          message: "{} matches any object here. Compare the field with toEqual.",
        },
      ],
    },
  },
  globalIgnores([".next/**", "next-env.d.ts"]),
]);
