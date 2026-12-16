import type { VerticalDefinition } from '../../vertical/definition.js';

export const nacionalidadResidencia: VerticalDefinition = {
  slug: 'nacionalidad_residencia',
  name: 'Nacionalidad por Residencia',
  description:
    'Asistencia informativa sobre el proceso de obtención de la nacionalidad española por residencia, incluyendo requisitos, plazos, documentación y examen CCSE.',
  enabled: true,
  version: '0.2.0',
  corpus: {
    namespace: 'vertical:nacionalidad_residencia',
    sources: [
      'Código Civil, arts. 17 a 24 (BOE-A-1889-4763)',
      'RD 1004/2015, procedimiento de nacionalidad por residencia (BOE-A-2015-12047)',
      'Ley 19/2015, disposición final séptima (BOE-A-2015-7851)',
      'RD 1155/2024, arts. 47, 52, 124 a 127 y 176: estancia por estudios y arraigo (BOE-A-2024-24099)',
      'Convenio de La Haya de 5 de octubre de 1961: apostilla (BOE-A-1978-24413)',
      'Instituto Cervantes: examen CCSE',
    ],
  },
  intake: {
    fields: ['countryOrigin', 'arrivalDate', 'residenceStatus', 'hasChildren'],
  },
  reminders: [
    {
      slug: 'children_option',
      label: 'Hijos menores: derecho de opción',
      description:
        'Las personas que estén o hayan estado sujetas a la patria potestad de un español tienen derecho a optar por la nacionalidad española (art. 20.1.a CC). Los menores de 18 años están exentos de las pruebas DELE y CCSE (Ley 19/2015, DF 7ª).',
      defaultDaysBeforeDeadline: 30,
    },
    {
      slug: 'gather_documents',
      label: 'Reunir documentación completa',
      description:
        'Documentos del art. 5 RD 1004/2015: solicitud en modelo normalizado, certificado de nacimiento del país de origen legalizado y traducido, pasaporte, justificante de la tasa y certificado de antecedentes penales del país de origen legalizado y traducido.',
      defaultDaysBeforeDeadline: 60,
    },
    {
      slug: 'schedule_ccse_exam',
      label: 'Reservar plaza para el examen CCSE',
      description:
        'El DELE A2 y el CCSE los diseña y administra el Instituto Cervantes (art. 6 RD 1004/2015). Consulta las convocatorias en su web.',
      defaultDaysBeforeDeadline: 90,
    },
    {
      slug: 'oath_after_grant',
      label: 'Jura o promesa tras la concesión',
      description:
        'La concesión caduca a los ciento ochenta días de su notificación si en ese plazo no se comparece para jurar o prometer y cumplir los requisitos del art. 23 CC (art. 21.4 CC).',
      defaultDaysBeforeDeadline: 14,
    },
  ],
};
