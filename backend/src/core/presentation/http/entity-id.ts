import { z } from 'zod';

/**
 * Id of a record in a route parameter or body. Gebeya tables use cuids (from
 * the original application) and AppCore tables use UUIDs; both are accepted,
 * anything that could not be an id is refused before it reaches a query.
 */
export const EntityIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid id');
