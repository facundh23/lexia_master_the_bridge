import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/rag/retrieve.js', () => ({
  retrieveWithACL: vi.fn(),
}));

import { retrieveWithACL } from '../../src/rag/retrieve.js';
import { SEED_CHUNKS } from '../../src/verticals/nacionalidad_residencia/corpus/seed.js';
import {
  CORPUS_SEARCH_RESULTS,
  createSearchCorpusTool,
  NO_VERIFIED_INFO,
  SEARCH_CORPUS_TOOL_NAME,
} from '../../src/agents/normativa/tools.js';

const searchTool = () =>
  createSearchCorpusTool({} as never, {} as never, 'u1', 'nacionalidad_residencia');

describe('search_corpus', () => {
  beforeEach(() => {
    vi.mocked(retrieveWithACL).mockReset();
  });

  it('se llama search_corpus', () => {
    expect(searchTool().name).toBe(SEARCH_CORPUS_TOOL_NAME);
  });

  describe('todo el corpus verificado (SPEC 10)', () => {
    it('pide tantos fragmentos como el límite del corpus', async () => {
      vi.mocked(retrieveWithACL).mockResolvedValue([]);
      await searchTool().invoke({ query: 'plazos' });
      expect(vi.mocked(retrieveWithACL).mock.calls[0]![3]).toMatchObject({
        nResults: CORPUS_SEARCH_RESULTS,
      });
    });

    // Con 5 fragmentos el art. 22.1 quedaba fuera en 7 de 21 preguntas de plazos. Si este
    // test falla, el corpus creció: sube el límite o mejora la búsqueda (embeddings, reranking).
    it('el corpus semilla cabe entero en una búsqueda', () => {
      expect(SEED_CHUNKS.length).toBeLessThanOrEqual(CORPUS_SEARCH_RESULTS);
    });
  });

  it('devuelve los fragmentos con su fuente', async () => {
    vi.mocked(retrieveWithACL).mockResolvedValue([
      {
        chunk: {
          id: 'c1',
          text: 'Artículo 22.1 del Código Civil. Diez años.',
          vertical: 'nacionalidad_residencia',
          visibility: 'public',
          sourceType: 'codigo_civil',
          sourceUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-1889-4763',
          chunkIdx: 1,
          chunkHash: 'h',
        },
        distance: 0.1,
      },
    ]);

    const out = await searchTool().invoke({ query: 'plazos' });
    expect(out).toContain('[Fragmento 1 — codigo_civil');
    expect(out).toContain('Artículo 22.1 del Código Civil. Diez años.');
  });

  async function expectNoVerifiedInfo() {
    const out = await searchTool().invoke({ query: 'arraigo' });
    expect(out).toBe(NO_VERIFIED_INFO);
    expect(out).toMatch(/no hay información verificada/i);
    expect(out).not.toMatch(/conocimiento general/i);
  }

  it('sin resultados, no invita a responder de memoria', async () => {
    vi.mocked(retrieveWithACL).mockResolvedValue([]);
    await expectNoVerifiedInfo();
  });

  it('si la búsqueda falla, no invita a responder de memoria', async () => {
    vi.mocked(retrieveWithACL).mockImplementation(async () => {
      throw new Error('down');
    });
    await expectNoVerifiedInfo();
  });
});
