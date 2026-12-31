import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";
import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  firebaseRulesPlugin.configs["flat/recommended"],
  globalIgnores(["dist/**", ".next/**", "out/**", "build/**", "next-env.d.ts", "template/**"]),
]);
