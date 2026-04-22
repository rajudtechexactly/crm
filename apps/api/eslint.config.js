// ESLint flat config.
// One hard rule enforced for Story 2.2+2.3: no raw $queryRaw / $executeRaw
// on the extended Prisma client, because those bypass tenant-scope
// auto-injection. The single legitimate escape hatch is
// `shared/db-escape.ts` — any raw SQL must flow through `rawPrisma()`
// from that file, with a comment explaining why.

import tsParser from "@typescript-eslint/parser";

const rawSqlMessage =
  "Raw SQL bypasses tenant-scope auto-injection. Use the scoped client or import rawPrisma() from shared/db-escape.ts with a comment justifying the cross-tenant operation.";

const restrictedSyntaxRules = [
  {
    // db.$queryRaw(...) / db.$executeRawUnsafe(...) — call form
    selector:
      "CallExpression[callee.property.name=/^\\$(query|execute)Raw(Unsafe)?$/]",
    message: rawSqlMessage,
  },
  {
    // db.$queryRaw`SELECT ...` / db.$executeRaw`...` — tagged-template form
    selector:
      "TaggedTemplateExpression[tag.property.name=/^\\$(query|execute)Raw(Unsafe)?$/]",
    message: rawSqlMessage,
  },
];

export default [
  {
    ignores: ["dist/**", "node_modules/**", "**/*.d.ts"],
  },
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: "module",
      },
    },
    rules: {
      "no-restricted-syntax": ["error", ...restrictedSyntaxRules],
    },
  },
  {
    // The escape-hatch file itself is allowed to export a raw client; its
    // consumers are what the rule protects.
    files: ["src/shared/db-escape.ts"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
  {
    // EmailWorker uses `FOR UPDATE SKIP LOCKED` to safely claim outbox rows
    // when multiple workers run; that needs raw SQL Prisma can't express.
    // Operates on a non-tenant-scoped table, so no cross-tenant risk.
    files: ["src/shared/email/EmailWorker.ts"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
];
