import { pgTable, text, timestamp, integer, uuid, unique } from 'drizzle-orm/pg-core';

/**
 * Borrados de cuenta que un almacén externo (MinIO, Chroma, Langfuse) no pudo completar (SPEC 07).
 * La cuenta ya no existe: user_id no tiene clave foránea. El worker de retención los reintenta.
 */
export const pendingErasures = pgTable(
  'pending_erasures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id').notNull(),
    store: text('store').notNull(),
    attempts: integer('attempts').notNull().default(1),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userStoreUnique: unique('pending_erasures_user_store_unique').on(table.userId, table.store),
  }),
);
