import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/rag/retrieve.js', () => ({
  retrieveWithACL: vi.fn(),
}));

import { retrieveWithACL } from '../../src/rag/retrieve.js';
import { SEED_CHUNKS } from '../../src/verticals/nacionalidad_residencia/corpus/seed.js';
import { CORPUS_SEARCH_RESULTS, searchCorpus } from '../../src/agents/normativa/tools.js';

const search = (query = 'plazos') =>
  searchCorpus({} as never, {} as never, query, {
    userId: 'u1',
    vertical: 'nacionalidad_residencia',
  });

const chunk = (id: string, text: string, sourceType = 'codigo_civil') => ({
  chunk: {
    id,
    text,
    vertical: 'nacionalidad_residencia',
    visibility: 'public',
    sourceType,
    sourceUrl: `https://www.boe.es/${id}`,
    chunkIdx: 1,
    chunkHash: 'h',
  },
  distance: 0.1,
});

describe('searchCorpus', () => {
  beforeEach(() => {
    vi.mocked(retrieveWithACL).mockReset();
  });

  describe('todo el corpus verificado (SPEC 10)', () => {
    it('pide tantos fragmentos como el límite del corpus, con el usuario y la vertical', async () => {
      vi.mocked(retrieveWithACL).mockResolvedValue([]);
      await search('plazos');
      const [, , query, options] = vi.mocked(retrieveWithACL).mock.calls[0]!;
      expect(query).toBe('plazos');
      expect(options).toMatchObject({
        userId: 'u1',
        vertical: 'nacionalidad_residencia',
        nResults: CORPUS_SEARCH_RESULTS,
      });
    });

    // Con 5 fragmentos el art. 22.1 quedaba fuera en 7 de 21 preguntas de plazos. Si este
    // test falla, el corpus creció: sube el límite o mejora la búsqueda (embeddings, reranking).
    it('el corpus semilla cabe entero en una búsqueda', () => {
      expect(SEED_CHUNKS.length).toBeLessThanOrEqual(CORPUS_SEARCH_RESULTS);
    });
  });

  it('devuelve un fragmento por resultado, numerado y con su fuente', async () => {
    vi.mocked(retrieveWithACL).mockResolvedValue([
      chunk('a', 'Artículo 22.1 del Código Civil. Diez años.'),
      chunk('b', 'RD 1004/2015, art. 11.3.', 'BOE'),
    ] as never);
    expect(await search()).toEqual([
      '[Fragmento 1 — codigo_civil (https://www.boe.es/a)]\nArtículo 22.1 del Código Civil. Diez años.',
      '[Fragmento 2 — BOE (https://www.boe.es/b)]\nRD 1004/2015, art. 11.3.',
    ]);
  });

  it('sin resultados, no devuelve fragmentos', async () => {
    vi.mocked(retrieveWithACL).mockResolvedValue([]);
    expect(await search('arraigo')).toEqual([]);
  });

  it('si la búsqueda falla, no devuelve fragmentos (y no lanza)', async () => {
    vi.mocked(retrieveWithACL).mockImplementation(async () => {
      throw new Error('down');
    });
    expect(await search('arraigo')).toEqual([]);
  });
});
