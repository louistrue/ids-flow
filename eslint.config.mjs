import next from "@next/eslint-plugin-next"
import reactHooks from "eslint-plugin-react-hooks"
import tseslint from "typescript-eslint"

export default tseslint.config(
  { ignores: [".next/**", "next-env.d.ts", "public/**", "lib/generated/**"] },
  tseslint.configs.recommended,
  next.configs["core-web-vitals"],
  reactHooks.configs.flat.recommended,
  {
    rules: {
      // Node data is still loosely typed in many places
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["error", { args: "none", ignoreRestSiblings: true }],
      // Effects here load schemas and saved state after mount, which has to set state
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/exhaustive-deps": "error",
    },
  },
)
