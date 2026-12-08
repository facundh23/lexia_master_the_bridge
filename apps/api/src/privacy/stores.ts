import { createDb } from '@lexia/db';
import { createMinioClient, createChromaClient, getCollection } from '@lexia/core/storage';
import type { ExternalStores } from './erasure.js';
import { deleteLangfuseTraces } from './langfuseTraces.js';

const BUCKET = process.env.MINIO_BUCKET ?? 'lexia-uploads';
const LANGFUSE_PROJECT_ID = process.env.LANGFUSE_PROJECT_ID ?? 'lexia-core';

/** Un id vacío o con "/" convertiría el prefijo en otro (o en todo el bucket). */
function assertSafeUserId(userId: string): void {
  if (!userId || userId.includes('/')) throw new Error('userId no válido para borrar');
}

function createExternalStores(): ExternalStores {
  const minio = createMinioClient();
  const chroma = createChromaClient();
  const langfuseUrl = process.env.LANGFUSE_DATABASE_URL;
  // Sin LANGFUSE_DATABASE_URL no hay trazas que borrar: no es un fallo.
  const langfuseDb = langfuseUrl ? createDb(langfuseUrl) : null;

  return {
    async deleteUploads(userId) {
      assertSafeUserId(userId);
      if (!(await minio.bucketExists(BUCKET))) return;
      const names: string[] = [];
      for await (const obj of minio.listObjectsV2(BUCKET, `${userId}/`, true)) {
        if (obj.name) names.push(obj.name);
      }
      if (names.length > 0) await minio.removeObjects(BUCKET, names);
    },

    async deleteVectors(userId) {
      assertSafeUserId(userId);
      const collection = await getCollection(chroma);
      await collection.delete({ where: { userId } });
    },

    async deleteTraces(userId) {
      assertSafeUserId(userId);
      if (!langfuseDb) return;
      await deleteLangfuseTraces(langfuseDb, { userId }, { projectId: LANGFUSE_PROJECT_ID });
    },

    async purgeTracesBefore(cutoff) {
      if (!langfuseDb) return 0;
      return deleteLangfuseTraces(
        langfuseDb,
        { before: cutoff },
        { projectId: LANGFUSE_PROJECT_ID },
      );
    },
  };
}

let stores: ExternalStores | null = null;

export function getExternalStores(): ExternalStores {
  stores ??= createExternalStores();
  return stores;
}
