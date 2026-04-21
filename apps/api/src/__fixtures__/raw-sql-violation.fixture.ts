// This fixture demonstrates that the no-raw-tenant-query ESLint rule fires
// on raw SQL against a tenant-scoped table. The offending line is suppressed
// below so that `npm run lint` stays green in the repo.
//
// To verify the rule:
//   1. Delete the `eslint-disable-next-line` comment below.
//   2. Run `npm run lint` in apps/api.
//   3. ESLint should fail with the `no-restricted-syntax` error defined in
//      eslint.config.js.
//   4. Restore the disable comment.

import { prisma } from "../shared/db.js";

export async function dangerouslyLeakInvites(): Promise<unknown> {
  const db = prisma();
  // eslint-disable-next-line no-restricted-syntax -- proof-of-rule fixture only
  return db.$queryRaw`SELECT * FROM invites`;
}
