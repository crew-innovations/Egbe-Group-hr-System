import { query } from './db.js';

export async function writeAudit({ actorId, action, entityType, entityId, before = null, after = null }) {
  if (!action || !entityType) return;
  await query(
    `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, before_data, after_data)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
    [
      actorId || null,
      String(action),
      String(entityType),
      entityId == null ? '' : String(entityId),
      JSON.stringify(before ?? null),
      JSON.stringify(after ?? null),
    ],
  );
}
