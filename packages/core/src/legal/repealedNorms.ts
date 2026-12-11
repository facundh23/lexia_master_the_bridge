/**
 * Normas derogadas que Lexia no debe citar como vigentes (SPEC 08).
 * Las usan el test del corpus y el rechazo determinista del validador.
 */
export interface RepealedNorm {
  name: string;
  pattern: RegExp;
  repealedBy: string;
}

export const REPEALED_NORMS: readonly RepealedNorm[] = [
  {
    name: 'RD 557/2011',
    pattern: /(?<![\d/])557\/2011(?![\d/])/,
    repealedBy: 'RD 1155/2024 (disposición derogatoria única)',
  },
  {
    name: 'RD 2393/2004',
    pattern: /(?<![\d/])2393\/2004(?![\d/])/,
    repealedBy: 'RD 557/2011',
  },
  {
    name: 'Ley 30/1992',
    pattern: /(?<![\d/])30\/1992(?![\d/])/,
    repealedBy: 'Ley 39/2015',
  },
];

export function findRepealedNorms(text: string): string[] {
  return REPEALED_NORMS.filter((norm) => norm.pattern.test(text)).map((norm) => norm.name);
}
