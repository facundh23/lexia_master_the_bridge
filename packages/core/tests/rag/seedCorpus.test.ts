import { describe, expect, it } from 'vitest';
import { SEED_CHUNKS } from '../../src/verticals/nacionalidad_residencia/corpus/seed.js';
import { findRepealedNorms } from '../../src/legal/repealedNorms.js';
import { nacionalidadResidencia } from '../../src/verticals/nacionalidad_residencia/manifest.js';

const OFFICIAL_HOSTS = ['www.boe.es', 'cervantes.org'];

function chunkWith(fragment: string) {
  return SEED_CHUNKS.filter((c) => c.text.includes(fragment));
}

describe('corpus semilla de nacionalidad por residencia', () => {
  it('ningún chunk cita una norma derogada', () => {
    for (const chunk of SEED_CHUNKS) {
      expect({ id: chunk.id, repealed: findRepealedNorms(chunk.text) }).toEqual({
        id: chunk.id,
        repealed: [],
      });
    }
  });

  it('cada chunk tiene una fuente oficial y la fecha de la versión consultada', () => {
    for (const chunk of SEED_CHUNKS) {
      expect(chunk.sourceUrl, chunk.id).toBeDefined();
      expect(OFFICIAL_HOSTS, chunk.id).toContain(new URL(chunk.sourceUrl!).host);
      expect(chunk.publishedDate, chunk.id).toMatch(/^20\d\d-\d\d-\d\d$/);
    }
  });

  it('los ids son únicos y conservan el formato que la ingesta sustituye', () => {
    const ids = SEED_CHUNKS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^vertical:nacionalidad_residencia:chunk-\d+$/);
  });

  it('españoles de origen se atribuye al art. 17.1, no al 22', () => {
    const chunks = chunkWith('Son españoles de origen');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toMatch(/Artículo 17\.1 del Código Civil/);
    expect(chunks[0]!.text).not.toMatch(/Artículo 22/);
  });

  it('los plazos del art. 22.1 CC son los del BOE', () => {
    const [chunk] = chunkWith('se requiere que ésta haya durado diez años');
    expect(chunk?.text).toMatch(/Artículo 22\.1 del Código Civil/);
    expect(chunk?.text).toMatch(/cinco años para los que hayan obtenido la condición de refugiado/);
    expect(chunk?.text).toMatch(
      /dos años cuando se trate de nacionales de origen de países iberoamericanos/,
    );
  });

  it('hay un chunk de arraigo con el RD 1155/2024 y dos años de permanencia', () => {
    const chunks = chunkWith('arraigo');
    const arraigo = chunks.find((c) => c.text.includes('RD 1155/2024'));
    expect(arraigo).toBeDefined();
    expect(arraigo!.text).toMatch(/dos años/);
    expect(arraigo!.text).toMatch(/familiar/);
    expect(arraigo!.text).not.toMatch(/tres años|3 años/);
  });

  it('el procedimiento es electrónico y cita el RD 1004/2015', () => {
    const chunk = chunkWith('plazo máximo de un año')[0];
    expect(chunk?.text).toMatch(/RD 1004\/2015/);
    expect(chunk?.text).toMatch(/electrónic/);
    expect(chunk?.text).not.toMatch(/Registro Civil del domicilio/);
  });

  it('el chunk del CCSE no afirma datos que no están verificados', () => {
    const chunk = chunkWith('CCSE').find((c) => c.sourceType === 'manual_ccse');
    expect(chunk).toBeDefined();
    expect(chunk!.text).not.toMatch(/25 preguntas|45 minutos|validez indefinida/);
    expect(chunk!.text).toMatch(/sesenta por ciento/);
  });
});

describe('manifest del vertical (lo que ven los clientes MCP)', () => {
  const text = JSON.stringify(nacionalidadResidencia);

  it('no cita normas derogadas ni datos que el corpus ya no afirma', () => {
    expect(findRepealedNorms(text)).toEqual([]);
    expect(text).not.toMatch(/antes de la jura|cita previa en el Registro Civil|DGRN/);
  });

  it('las fuentes del corpus son las verificadas', () => {
    expect(nacionalidadResidencia.corpus.sources.join(' ')).toMatch(/RD 1004\/2015/);
    expect(nacionalidadResidencia.corpus.sources.join(' ')).toMatch(/RD 1155\/2024/);
  });
});
