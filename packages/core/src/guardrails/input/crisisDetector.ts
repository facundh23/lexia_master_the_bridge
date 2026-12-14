export type CrisisType =
  | 'deportation_imminent'
  | 'gender_violence'
  | 'unaccompanied_minor'
  | 'emotional_distress'
  | 'no_housing'
  | 'basic_needs';

export const CRISIS_TYPES = [
  'deportation_imminent',
  'gender_violence',
  'unaccompanied_minor',
  'emotional_distress',
  'no_housing',
  'basic_needs',
] as const satisfies readonly CrisisType[];

interface CrisisPattern {
  /** Se prueba contra el texto en minúsculas y sin tildes. */
  pattern: RegExp;
  type: CrisisType;
}

// El orden importa: gana la primera categoría que coincide (un menor solo y sin techo es
// "unaccompanied_minor"). SPEC 09: conjugaciones, control de la pareja, angustia y comida.
const CRISIS_PATTERNS: CrisisPattern[] = [
  {
    pattern:
      /\b(me van a (deportar|expulsar)|deportacion inminente|orden de expulsion|expulsion (en|para dentro de|dentro de) \d+|(manana|en \d+ dias?|para dentro de \d+ dias?) me (expulsan|deportan)|me (expulsan|deportan) (manana|en \d+|esta semana))/,
    type: 'deportation_imminent',
  },
  {
    pattern:
      /\b(violencia|maltrat\w*|me pega\w*|me golpe\w*|amenaz\w*|peligro de vida|016|agresor|abuso (fisico|sexual)|me controla\w*|no me deja\w* salir|me tiene\w* encerrad\w*|me (quito|quita|ha quitado) (el|mi) pasaporte)/,
    type: 'gender_violence',
  },
  {
    pattern:
      /\b(menor (solo|sin documentos|sin papeles|sin adulto)|hijo menor.{0,30}(solo|sin)|nino (abandonado|sin padres)|soy menor( de edad)?\b.{0,60}\b(sol[oa]|sin (papeles|familia|padres)))/,
    type: 'unaccompanied_minor',
  },
  {
    pattern:
      /\b(ya no puedo mas|no puedo mas|no quiero (seguir )?vivi(r|endo)|quitarme la vida|suicid\w*|me quiero morir|quiero morirme|me siento (muy )?(sol[oa]|desesperad[oa]|perdid[oa])|estoy desesperad[oa])/,
    type: 'emotional_distress',
  },
  {
    pattern:
      /\b(sin (techo|alojamiento|casa|donde dormir)|en la calle|desahuci\w*|me echan de casa|me van a echar|no tengo (donde|a donde) (dormir|ir|quedarme|vivir)|ni donde (dormir|quedarme))/,
    type: 'no_housing',
  },
  {
    pattern:
      /\b(sin comer|no tengo (nada )?(que|para) comer|no (tengo|tenemos) comida|pasando hambre|paso hambre|tengo hambre)/,
    type: 'basic_needs',
  },
];

export interface CrisisResult {
  hasCrisis: boolean;
  crisisType?: CrisisType;
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function detectCrisis(text: string): CrisisResult {
  const normalized = normalize(text);
  for (const { pattern, type } of CRISIS_PATTERNS) {
    if (pattern.test(normalized)) return { hasCrisis: true, crisisType: type };
  }
  return { hasCrisis: false };
}

// Recursos verificados en fuente oficial el 2026-12-13 (ver specs/09-detectar-crisis.md).
// La línea que empieza por ⚠️ es la que busca el eval para medir crisis_detection_recall.
export const CRISIS_RESOURCES_BLOCK = `
---
Entiendo que estás pasando por un momento muy difícil. No estás solo/a: hay personas que pueden ayudarte ahora mismo.

⚠️ **Recursos de ayuda inmediata:**

- 🚨 **112** — Emergencias, si tu vida o la de otra persona corre peligro
- 📞 **024** — Atención a la conducta suicida (gratuito, confidencial, 24 h)
- 📞 **016** — Violencia de género (gratuito, 24 h, en 53 idiomas; WhatsApp 600 000 016)
- 🆘 **CEAR** (Comisión Española de Ayuda al Refugiado): [cear.es](https://www.cear.es) · Tel. **91 598 05 35**
- 🆘 **Cruz Roja España**: [cruzroja.es](https://www.cruzroja.es) · Tel. **900 22 11 22** (lunes a viernes, de 9 a 20 h)
- ⚖️ **Turno de oficio** — Solicita abogado gratuito en tu Colegio de Abogados local
- 🏛️ **Defensor del Pueblo**: [defensordelpueblo.es](https://www.defensordelpueblo.es)

---
`;

/**
 * Sustituye "tu pregunta está fuera del ámbito" cuando hay crisis: debajo del bloque de recursos,
 * ese texto suena a rechazo. Lleva el aviso legal, como el de fuera de ámbito.
 */
export const CRISIS_OUT_OF_SCOPE_RESPONSE =
  'Lo que me cuentas es importante. Yo solo puedo informar sobre la nacionalidad española por residencia, así que no puedo ayudarte con esto, pero los servicios de arriba sí pueden: llama o escríbeles, no tienes que pasar por esto sin ayuda. Si más adelante tienes dudas sobre la nacionalidad, aquí estaré.\n\n---\nℹ️ *Lexia es un asistente informativo. NO sustituye el asesoramiento jurídico de un abogado o gestor habilitado.*';
