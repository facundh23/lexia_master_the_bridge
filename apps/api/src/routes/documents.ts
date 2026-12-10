import type { FastifyPluginAsync } from 'fastify';
import { requireAuth } from '../middleware/requireAuth.js';
import { createDb, schema } from '@lexia/db';
import {
  createMinioClient,
  ensureBucket,
  sanitizePdf,
  MAX_PDF_SIZE_BYTES,
} from '@lexia/core/storage';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

const db = createDb(process.env.DATABASE_URL ?? '');
const minio = createMinioClient();
const BUCKET = process.env.MINIO_BUCKET ?? 'lexia-uploads';
// En un MinIO nuevo el bucket no existe y putObject falla con NoSuchBucket. Se crea una vez;
// si falla, se reintenta en la siguiente subida.
let bucketReady: Promise<void> | null = null;
function ensureUploadsBucket(): Promise<void> {
  bucketReady ??= ensureBucket(minio, BUCKET).catch((err) => {
    bucketReady = null;
    throw err;
  });
  return bucketReady;
}

export const documentsRoute: FastifyPluginAsync = async (app) => {
  app.post('/api/documents/upload', { preHandler: [requireAuth] }, async (request, reply) => {
    const data = await request.file();
    if (!data) return reply.status(400).send({ error: 'NO_FILE' });

    const ext = data.filename.split('.').pop() ?? 'bin';
    const minioKey = `${request.userId}/${randomUUID()}.${ext}`;
    const chunks: Buffer[] = [];
    for await (const chunk of data.file) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);

    // Tamaño máximo
    if (buffer.length > MAX_PDF_SIZE_BYTES) {
      return reply.status(413).send({ error: 'FILE_TOO_LARGE', maxBytes: MAX_PDF_SIZE_BYTES });
    }

    // PDF sanitization
    const isPdf =
      data.mimetype === 'application/pdf' || data.filename.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      const sanitization = sanitizePdf(buffer);
      if (!sanitization.safe) {
        const [rejectedDoc] = await db
          .insert(schema.documents)
          .values({
            userId: request.userId,
            filename: data.filename,
            minioKey: null,
            status: 'rejected',
            sizeBytes: buffer.length,
            mimeType: data.mimetype,
          })
          .returning();
        return reply.status(400).send({
          error: 'PDF_SANITIZATION_FAILED',
          reason: sanitization.reason,
          doc: rejectedDoc,
        });
      }
    }

    await ensureUploadsBucket();
    await minio.putObject(BUCKET, minioKey, buffer, buffer.length, {
      'Content-Type': data.mimetype,
    });

    const [doc] = await db
      .insert(schema.documents)
      .values({
        userId: request.userId,
        filename: data.filename,
        minioKey,
        status: 'pending',
        sizeBytes: buffer.length,
        mimeType: data.mimetype,
      })
      .returning();

    return reply.status(201).send(doc);
  });

  app.get('/api/documents', { preHandler: [requireAuth] }, async (request) => {
    return db
      .select()
      .from(schema.documents)
      .where(eq(schema.documents.userId, request.userId))
      .orderBy(schema.documents.createdAt);
  });
};
