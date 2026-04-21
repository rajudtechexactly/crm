/**
 * Scaffold base class for tenant-scoped repositories.
 *
 * Subclasses bind to a single Prisma model delegate. The delegate comes from
 * the *extended* client (shared/db.ts), so every method automatically inherits
 * the `tenant_id` auto-injection from the current `runInTenantContext` scope.
 *
 * First real consumer: Story 3.1+3.2+3.4 — `LeadRepo extends BaseTenantRepo<PrismaClient['lead']>`.
 * Keeping this minimal until a real module hits; don't over-abstract now.
 */
export abstract class BaseTenantRepo<TDelegate> {
  constructor(protected readonly delegate: TDelegate) {}
}
