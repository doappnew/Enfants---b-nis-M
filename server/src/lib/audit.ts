import type { Request } from 'express';
import { db, schema } from '../db/index.js';

export async function audit(
  req: Request | null,
  action: string,
  opts: { entity?: string; entityId?: string; schoolId?: string | null; details?: Record<string, unknown>; userId?: string | null } = {},
) {
  try {
    await db.insert(schema.auditLogs).values({
      userId: opts.userId ?? req?.user?.id ?? null,
      schoolId: opts.schoolId ?? req?.user?.schoolId ?? null,
      action,
      entity: opts.entity,
      entityId: opts.entityId,
      details: opts.details ?? {},
      ip: req?.ip,
    });
  } catch (e) { console.error('[audit] échec', e); }
}
