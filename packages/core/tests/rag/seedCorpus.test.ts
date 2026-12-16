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

  it('estudiar es estancia, no residencia, y el texto no afirma si cuenta para la nacionalidad', () => {
    const chunk = chunkWith('estancia de larga duración por estudios')[0];
    expect(chunk?.sourceUrl).toBe('https://www.boe.es/buscar/act.php?id=BOE-A-2024-24099');
    expect(chunk!.text).toMatch(/art\. 47\.3/);
    expect(chunk!.text).toMatch(/art\. 176/);
    expect(chunk!.text).toMatch(/50 %/);
    expect(chunk!.text).not.toMatch(
      /no cuenta para la nacionalidad|sí cuenta para la nacionalidad/,
    );
  });

  it('la residencia continuada cita el art. 22.3 CC y no inventa un límite de ausencias', () => {
    const chunk = chunkWith('no define qué es residencia continuada')[0];
    expect(chunk?.sourceUrl).toBe('https://www.boe.es/buscar/act.php?id=BOE-A-1889-4763');
    expect(chunk!.text).toMatch(/legal, continuada e inmediatamente anterior/);
    expect(chunk!.text).not.toMatch(/6 meses|seis meses|90 días|noventa días/);
  });

  it('la apostilla cita el Convenio de La Haya publicado en el BOE', () => {
    const chunk = chunkWith('apostilla')[0];
    expect(chunk?.sourceUrl).toBe('https://www.boe.es/buscar/doc.php?id=BOE-A-1978-24413');
    expect(chunk!.text).toMatch(/legalizado y traducido/);
    expect(chunk!.text).toMatch(/5 de octubre de 1961/);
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
