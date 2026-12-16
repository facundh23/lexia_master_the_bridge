import type { CorpusChunk } from '../../../rag/types.js';
import { hashChunk } from '../../../rag/chunk.js';

const VERTICAL = 'nacionalidad_residencia';

// Fuentes verificadas en el SPEC 08. publishedDate es la fecha de la versión
// consolidada consultada (o de la consulta, si la página no la indica).
const CODIGO_CIVIL = {
  sourceType: 'codigo_civil',
  sourceUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-1889-4763',
  publishedDate: '2025-01-03',
} as const;
const RD_1004_2015 = {
  sourceType: 'BOE',
  sourceUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-2015-12047',
  publishedDate: '2024-09-10',
} as const;
const LEY_19_2015 = {
  sourceType: 'BOE',
  sourceUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-2015-7851',
  publishedDate: '2026-12-11',
} as const;
const RD_1155_2024 = {
  sourceType: 'BOE',
  sourceUrl: 'https://www.boe.es/buscar/act.php?id=BOE-A-2024-24099',
  publishedDate: '2026-12-10',
} as const;
// Convenio de La Haya de 5 de octubre de 1961 (apostilla), publicado en el BOE el 25/09/1978
// y sin texto consolidado: la fecha es la de la consulta (SPEC 14).
const CONVENIO_APOSTILLA = {
  sourceType: 'BOE',
  sourceUrl: 'https://www.boe.es/buscar/doc.php?id=BOE-A-1978-24413',
  publishedDate: '2026-12-16',
} as const;
const CCSE_CERVANTES = {
  sourceType: 'manual_ccse',
  sourceUrl: 'https://cervantes.org/es/examenes/ccse',
  publishedDate: '2026-12-11',
} as const;

const rawChunks: Omit<CorpusChunk, 'id' | 'chunkHash' | 'vertical' | 'visibility'>[] = [
  {
    ...CODIGO_CIVIL,
    chunkIdx: 0,
    text: 'Artículo 17.1 del Código Civil. Son españoles de origen: a) Los nacidos de padre o madre españoles. b) Los nacidos en España de padres extranjeros si, al menos, uno de ellos hubiera nacido también en España. Se exceptúan los hijos de funcionario diplomático o consular acreditado en España. c) Los nacidos en España de padres extranjeros, si ambos carecieren de nacionalidad o si la legislación de ninguno de ellos atribuye al hijo una nacionalidad. d) Los nacidos en España cuya filiación no resulte determinada. La nacionalidad de origen no se adquiere por residencia: la nacionalidad por residencia la regula el artículo 22.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 1,
    text: 'Artículo 22.1 del Código Civil. Para la concesión de la nacionalidad por residencia se requiere que ésta haya durado diez años. Serán suficientes cinco años para los que hayan obtenido la condición de refugiado y dos años cuando se trate de nacionales de origen de países iberoamericanos, Andorra, Filipinas, Guinea Ecuatorial o Portugal o de sefardíes.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 2,
    text: 'Artículo 22.2 del Código Civil. Bastará el tiempo de residencia de un año para: a) El que haya nacido en territorio español. b) El que no haya ejercitado oportunamente la facultad de optar. c) El que haya estado sujeto legalmente a la tutela, curatela con facultades de representación plena, guarda o acogimiento de un ciudadano o institución españoles durante dos años consecutivos, incluso si continuare en esta situación en el momento de la solicitud. d) El que al tiempo de la solicitud llevare un año casado con español o española y no estuviere separado legalmente o de hecho. e) El viudo o viuda de española o español, si a la muerte del cónyuge no existiera separación legal o de hecho. f) El nacido fuera de España de padre o madre, abuelo o abuela, que originariamente hubieran sido españoles.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 3,
    text: 'Artículo 22, apartados 3, 4 y 5, del Código Civil. 3. En todos los casos, la residencia habrá de ser legal, continuada e inmediatamente anterior a la petición. A los efectos de lo previsto en el párrafo d) del apartado anterior, se entenderá que tiene residencia legal en España el cónyuge que conviva con funcionario diplomático o consular español acreditado en el extranjero. 4. El interesado deberá justificar, en el expediente regulado por la legislación del Registro Civil, buena conducta cívica y suficiente grado de integración en la sociedad española. 5. La concesión o denegación de la nacionalidad por residencia deja a salvo la vía judicial contencioso-administrativa.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 4,
    text: 'Artículo 23 del Código Civil. Son requisitos comunes para la validez de la adquisición de la nacionalidad española por opción, carta de naturaleza o residencia: a) Que el mayor de catorce años y capaz para prestar una declaración por sí jure o prometa fidelidad al Rey y obediencia a la Constitución y a las leyes. b) Que la misma persona declare que renuncia a su anterior nacionalidad. Quedan a salvo de este requisito los naturales de países mencionados en el apartado 1 del artículo 24 y los sefardíes originarios de España. c) Que la adquisición se inscriba en el Registro Civil español.',
  },
  {
    ...RD_1004_2015,
    chunkIdx: 5,
    text: 'Pruebas DELE y CCSE para la nacionalidad por residencia (RD 1004/2015, art. 6, y Ley 19/2015, disposición final séptima). Los interesados deben superar el examen del diploma de español como lengua extranjera (DELE) de nivel A2 como mínimo y la prueba de conocimientos constitucionales y socioculturales de España (CCSE). Ambas pruebas las diseña y administra el Instituto Cervantes. Están dispensados del DELE los nacionales de Argentina, Bolivia, Chile, Colombia, Costa Rica, Cuba, Ecuador, El Salvador, Guatemala, Guinea Ecuatorial, Honduras, México, Nicaragua, Panamá, Paraguay, Perú, Puerto Rico, República Dominicana, Uruguay y Venezuela (art. 6.5 RD 1004/2015). Están exentos de ambas pruebas los menores de dieciocho años y las personas con capacidad modificada judicialmente (Ley 19/2015, DF 7ª.3). El Instituto Cervantes ofrece adaptaciones para personas con discapacidad (art. 6.7).',
  },
  {
    ...CCSE_CERVANTES,
    chunkIdx: 6,
    text: 'Examen CCSE (Conocimientos Constitucionales y Socioculturales de España). Es un examen elaborado por el Instituto Cervantes que evalúa el conocimiento de la Constitución y de la realidad sociocultural española. Según el art. 6.3 del RD 1004/2015, la prueba está formada por un sesenta por ciento de preguntas sobre la Constitución y la organización administrativa y territorial de España y un cuarenta por ciento sobre la cultura, la historia y la sociedad españolas; todas las preguntas son de respuesta cerrada y tienen el mismo valor. Las pruebas son presenciales, aunque el Instituto Cervantes puede administrarlas a distancia (art. 6.2). El número de preguntas, la nota para aprobar y la duración los fija el Instituto Cervantes en su manual oficial; el contenido del Manual CCSE 2027 rige en las pruebas desde enero de 2027.',
  },
  {
    ...RD_1004_2015,
    chunkIdx: 7,
    text: 'Procedimiento de nacionalidad por residencia (RD 1004/2015). La tramitación tiene carácter electrónico en todas sus fases (art. 3.1). El procedimiento se inicia con la solicitud en modelo normalizado, presentada a través de la aplicación electrónica correspondiente (art. 4.1). Documentos (art. 5): modelo normalizado de solicitud; certificado de nacimiento del país de origen debidamente legalizado y traducido, en su caso; pasaporte, salvo refugiados o apátridas; justificante del pago de la tasa; y certificado de antecedentes penales del país de origen debidamente legalizado y traducido. La tasa es de 100 euros (Ley 19/2015, DF 7ª.4). Si no se subsanan los defectos en tres meses, se tiene al interesado por desistido (art. 10.2). El procedimiento debe resolverse y notificarse en el plazo máximo de un año desde que la solicitud entra en la Dirección General; transcurrido ese plazo sin resolución expresa, la solicitud se entiende desestimada (art. 11.3).',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 8,
    text: 'Hijos menores y nacionalidad por residencia (Código Civil y Ley 19/2015). La concesión al progenitor no se extiende automáticamente a los hijos. Tienen derecho a optar por la nacionalidad española las personas que estén o hayan estado sujetas a la patria potestad de un español (art. 20.1.a CC). Quien no haya ejercitado oportunamente la facultad de optar puede pedir la nacionalidad con un año de residencia (art. 22.2.b CC). Los menores de dieciocho años están exentos de las pruebas DELE y CCSE (Ley 19/2015, DF 7ª.3). La jura o promesa solo la presta el mayor de catorce años (art. 23.a CC).',
  },
  {
    ...RD_1004_2015,
    chunkIdx: 10,
    text: 'Antecedentes penales y buena conducta cívica. El interesado debe justificar buena conducta cívica y suficiente grado de integración en la sociedad española (art. 22.4 del Código Civil). Con la solicitud se aporta el certificado de antecedentes penales del país de origen, debidamente legalizado y traducido (art. 5.3 RD 1004/2015). La concesión o denegación deja a salvo la vía judicial contencioso-administrativa (art. 22.5 CC). Cómo se valoran unos antecedentes concretos depende de cada expediente y debe consultarse con un profesional.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 11,
    text: 'Familiares de quien obtiene la nacionalidad (Código Civil). La nacionalidad por residencia se concede a la persona que la solicita. Sus hijos que estén o hayan estado sujetos a su patria potestad tienen derecho a optar por la nacionalidad española (art. 20.1.a). El cónyuge puede pedirla por residencia con un año si al tiempo de la solicitud lleva un año casado con español o española y no está separado legalmente o de hecho (art. 22.2.d). Estos artículos no incluyen a otros familiares, como padres o hermanos: cada uno ha de cumplir por su cuenta los requisitos de alguna de las vías del Código Civil.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 12,
    text: 'Renuncia a la nacionalidad anterior (art. 23.b del Código Civil). Para adquirir la nacionalidad española por residencia, la persona debe declarar que renuncia a su anterior nacionalidad. Quedan a salvo de este requisito los naturales de países mencionados en el apartado 1 del artículo 24 y los sefardíes originarios de España. Si el país de origen reconoce o no esa renuncia depende de su propia legislación.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 13,
    text: 'Jura o promesa y caducidad de la concesión (arts. 21.4 y 23 del Código Civil). El mayor de catorce años y capaz para prestar una declaración por sí debe jurar o prometer fidelidad al Rey y obediencia a la Constitución y a las leyes (art. 23.a); jura y promesa son alternativas. La adquisición debe inscribirse en el Registro Civil español (art. 23.c). Las concesiones por residencia caducan a los ciento ochenta días siguientes a su notificación si en ese plazo el interesado no comparece ante funcionario competente para cumplir los requisitos del artículo 23 (art. 21.4).',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 14,
    text: 'Residencia de un año para los nacidos en España (art. 22.2.a del Código Civil). Bastará el tiempo de residencia de un año para el que haya nacido en territorio español. Como en todos los casos, la residencia habrá de ser legal, continuada e inmediatamente anterior a la petición (art. 22.3). Nacer en España no da por sí solo la nacionalidad de origen salvo en los supuestos del art. 17.1.',
  },
  {
    ...RD_1155_2024,
    chunkIdx: 15,
    text: 'Arraigo y nacionalidad: residencia irregular (RD 1155/2024, Reglamento de extranjería en vigor desde el 20 de mayo de 2025). El tiempo en situación irregular no cuenta para la nacionalidad, porque la residencia ha de ser legal (art. 22.3 del Código Civil): el plazo empieza a contar desde que se tiene residencia legal. Una vía para obtener residencia legal es la autorización de residencia temporal por circunstancias excepcionales por arraigo (arts. 124 a 127 RD 1155/2024). El art. 125.1 prevé cinco tipos de arraigo: de segunda oportunidad, sociolaboral, social, socioformativo y familiar. Con carácter general se exige haber permanecido de forma continuada en España durante dos años (art. 126.b); el arraigo familiar no exige un periodo mínimo de permanencia. El RD 1155/2024 derogó el reglamento anterior. Los requisitos de cada tipo de arraigo deben consultarse con un profesional o en la Oficina de Extranjería.',
  },
  {
    ...RD_1155_2024,
    chunkIdx: 16,
    text: 'Estudiantes y residencia legal (RD 1155/2024, Reglamento de extranjería). Quien está en España con un visado o una autorización de estancia por estudios, movilidad de alumnos, servicios de voluntariado o actividades formativas se encuentra en situación de estancia de larga duración, no de residencia (art. 47.3; el art. 47.4 regula por separado la situación de residencia). La autorización de estancia de larga duración por estudios es la que habilita a permanecer en España más de noventa días para estudiar (art. 52.1). Para la nacionalidad por residencia, el art. 22.3 del Código Civil exige que la residencia sea legal, continuada e inmediatamente anterior a la petición. El reglamento solo regula el cómputo del tiempo de estudios para la autorización de residencia de larga duración-UE: cuenta al 50 % de su duración, y solo si al pedirla la persona ya está en situación de residencia (art. 176). El reglamento no regula cómo se computa ese tiempo para la nacionalidad. Cómo afecta a un caso concreto debe consultarse con un profesional.',
  },
  {
    ...CODIGO_CIVIL,
    chunkIdx: 17,
    text: 'Residencia continuada y ausencias de España (art. 22.3 y 22.5 del Código Civil). En todos los casos, la residencia habrá de ser legal, continuada e inmediatamente anterior a la petición (art. 22.3). El Código Civil no define qué es residencia continuada ni fija cuántas ausencias de España, ni de qué duración, la interrumpen. Lo valora la Administración en cada expediente, y la concesión o denegación deja a salvo la vía judicial contencioso-administrativa (art. 22.5). Cómo afectan unas ausencias concretas debe consultarse con un profesional.',
  },
  {
    ...CONVENIO_APOSTILLA,
    chunkIdx: 18,
    text: 'Legalización y apostilla de documentos extranjeros (RD 1004/2015, art. 5, y Convenio de La Haya de 5 de octubre de 1961, BOE núm. 229, de 25 de septiembre de 1978). Para la nacionalidad por residencia, el art. 5 del RD 1004/2015 exige que el certificado de nacimiento y el certificado de antecedentes penales del país de origen estén cada uno debidamente legalizado y traducido, en su caso. El Convenio de La Haya se aplica a los documentos públicos autorizados en un Estado contratante que deban presentarse en otro: documentos judiciales, administrativos, notariales y certificaciones oficiales puestas sobre documentos privados; no se aplica a los expedidos por agentes diplomáticos o consulares (art. 1). Cada Estado contratante exime de legalización a esos documentos (art. 2), y la única formalidad que puede exigirse es la apostilla, expedida por la autoridad competente del Estado del que procede el documento (art. 3). Si el país de origen es parte del Convenio y qué autoridad expide allí la apostilla debe consultarse con el consulado o con un profesional.',
  },
];

export const SEED_CHUNKS: CorpusChunk[] = rawChunks.map((chunk) => ({
  ...chunk,
  vertical: VERTICAL,
  visibility: 'public',
  id: `vertical:nacionalidad_residencia:chunk-${chunk.chunkIdx}`,
  chunkHash: hashChunk(chunk.text),
}));
