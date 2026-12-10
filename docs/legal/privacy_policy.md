# Política de privacidad

**Versión:** 1.1
**Fecha:** 8 de diciembre de 2026

Lexia es un proyecto de portfolio que todavía no está abierto al público. Esta política describe lo que hace el sistema tal como está construido. Antes de abrirlo a usuarios reales, la revisará un profesional.

## 1. Quién es el responsable

Facundo Herrera, autor de Lexia, persona física sin empresa constituida. Para cualquier cuestión de privacidad, escribe a la dirección de contacto que figura en el [aviso legal](/aviso-legal).

No es obligatorio designar un delegado de protección de datos (art. 37 RGPD), porque el tratamiento no es a gran escala.

## 2. Qué es Lexia

Lexia es un **sistema de inteligencia artificial** que informa sobre la nacionalidad española por residencia. Sus respuestas las genera un modelo de lenguaje a partir de normativa oficial. Son orientativas: Lexia no presta asesoramiento jurídico y no toma decisiones sobre tu caso. Quien decide es la Administración.

## 3. Qué datos tratamos, para qué y con qué base

| Datos                                                                                                              | Para qué                                                                                     | Base jurídica (RGPD)                                                                                     |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Cuenta: email, nombre, contraseña (solo su hash), fecha y versión de la aceptación de los términos                 | Crear tu cuenta, iniciar sesión, verificar tu email                                          | Ejecución del contrato (art. 6.1.b): los términos que aceptas al registrarte                             |
| Expediente: país de origen, fecha de inicio de la residencia, situación de residencia, hijos                       | Calcular plazos y personalizar las respuestas                                                | Ejecución del contrato (art. 6.1.b)                                                                      |
| Conversaciones: tus mensajes y las respuestas                                                                      | Responder tus consultas y mantener el contexto de la conversación                            | Ejecución del contrato (art. 6.1.b)                                                                      |
| Documentos que subas por la API (la web no ofrece esta función): el archivo, su nombre y su texto indexado         | Usarlos como contexto en tus consultas                                                       | Ejecución del contrato (art. 6.1.b)                                                                      |
| Simulacros CCSE: preguntas, respuestas y resultado                                                                 | Que puedas practicar el examen y retomar un simulacro                                        | Ejecución del contrato (art. 6.1.b)                                                                      |
| Sesión: dirección IP y navegador (user-agent)                                                                      | Mantener la sesión iniciada y detectar accesos indebidos                                     | Interés legítimo en la seguridad (art. 6.1.f)                                                            |
| Registro de auditoría: qué acción se hizo, cuándo y por qué cuenta. No guarda el texto de las consultas bloqueadas | Seguridad, trazabilidad y detección de abusos                                                | Interés legítimo en la seguridad (art. 6.1.f) y obligación de seguridad (art. 32)                        |
| Consumo: tokens usados al mes                                                                                      | Aplicar el límite gratuito (50.000 tokens al mes)                                            | Ejecución del contrato (art. 6.1.b)                                                                      |
| Revisión humana: la conversación de un cálculo de elegibilidad que puede estar mal (sección 5)                     | Que una persona compruebe el resultado                                                       | Interés legítimo en la exactitud de la información y en protegerte de un cálculo incompleto (art. 6.1.f) |
| Trazas técnicas: consulta ya redactada, respuesta, tiempos y ruta interna                                          | Medir la calidad y depurar errores                                                           | Interés legítimo en la calidad del servicio (art. 6.1.f)                                                 |
| Solo profesionales: número de colegiación y colegio profesional                                                    | Verificar que eres un profesional colegiado antes de darte acceso al canal profesional (MCP) | Ejecución del contrato con el profesional (art. 6.1.b)                                                   |

Cuando la base es el interés legítimo, puedes oponerte (sección 8). Tus datos no se usan para publicidad, no se venden y no se usan para entrenar modelos.

### Datos especialmente protegidos

Lexia no te pide datos de salud, religión, origen étnico, orientación sexual ni otras categorías especiales (art. 9 RGPD), y no los necesita. Te pedimos que no los incluyas en tus consultas. Si aparecen, un filtro automático intenta minimizarlos antes de enviarlos al modelo de lenguaje.

Antes de enviar tu mensaje al modelo, Lexia también redacta documentos de identidad, números de cuenta y datos similares. El mensaje original sí se guarda tal cual en tu conversación.

## 4. Quién más trata tus datos

| Proveedor                      | Qué hace                                                                                                                         | Dónde                    | Garantía                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------- |
| Anthropic, PBC                 | Modelo de lenguaje (Claude) que genera las respuestas. Recibe tu mensaje ya redactado y el historial reciente de la conversación | Estados Unidos           | Cláusulas contractuales tipo de la Comisión Europea         |
| Langfuse (instalado por Lexia) | Trazas técnicas                                                                                                                  | Mismo servidor que Lexia | No es un tercero: se ejecuta en la infraestructura de Lexia |

La base de datos, el buscador de normativa y el almacenamiento de archivos se ejecutan en la infraestructura de Lexia. La configuración por defecto no usa otros proveedores. Si en el futuro se añade alguno (por ejemplo, para el envío de emails o los embeddings), se actualizará esta lista antes de usarlo.

## 5. Revisión humana de los cálculos de elegibilidad

Cuando calculas si cumples el plazo de residencia, el cálculo es automático. Hay casos en los que el sistema no puede comprobar algún requisito, por ejemplo si la residencia no es legal o si te acoges a un supuesto del art. 22.2 del Código Civil con requisitos que el código no verifica. En esos casos, Lexia registra una solicitud de revisión y una persona del equipo **lee esa conversación** para comprobar el resultado.

- Te avisamos en ese momento, en la misma respuesta, y solo si la solicitud se guardó.
- Solo se accede a la conversación de la solicitud, y cada acceso queda registrado.
- No es una decisión sobre tu caso: Lexia no toma decisiones con efecto jurídico (art. 22 RGPD).
- Puedes oponerte escribiendo a la dirección de contacto. Se borrarán tus solicitudes de revisión y no se revisarán tus conversaciones. Mientras Lexia no esté abierta al público, la oposición se atiende a mano.

## 6. Cuánto tiempo guardamos tus datos

| Datos                                                                             | Cuánto tiempo                                                                                                                                             |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cuenta, expediente, conversaciones, simulacros, consumo y solicitudes de revisión | Hasta que borres tu cuenta.                                                                                                                               |
| Documentos subidos por la API                                                     | Hasta que borres tu cuenta. Se borran el registro, el archivo y, si lo hubiera, su índice.                                                                |
| Sesión (IP y navegador)                                                           | Hasta que cierres sesión o caduque (7 días). Las sesiones caducadas se borran al día siguiente.                                                           |
| Trazas técnicas                                                                   | 90 días. Al borrar tu cuenta se borran todas las tuyas.                                                                                                   |
| Registro de auditoría                                                             | 1 año desde cada acción, también si borras tu cuenta: queda asociado a un identificador interno que ya no apunta a nadie y sin el texto de tus consultas. |

Los plazos se aplican con un borrado automático diario.

**Al borrar tu cuenta** se borran a la vez tus datos de la base de datos, los archivos que subiste y tus trazas técnicas. Si alguno de esos sistemas no responde en ese momento, tu cuenta se borra igualmente y lo que falte se borra en cuanto vuelva a estar disponible.

El registro de auditoría es la única excepción, y se conserva por seguridad: si se borrara con la cuenta, cualquiera podría borrar el rastro de un abuso simplemente borrando su cuenta.

## 7. Cómo protegemos tus datos

- Contraseñas: solo se guarda su hash, nunca la contraseña. Al registrarte se comprueba que no aparezca en filtraciones conocidas.
- Expediente: el país de origen y las notas se cifran en la base de datos con AES-256-GCM.
- Cada cuenta solo puede ver sus propios datos. El canal profesional exige un token personal y la verificación de colegiación.
- Comunicaciones cifradas (HTTPS) en producción.
- Filtros de entrada y salida para evitar fugas de datos y manipulaciones del modelo.

## 8. Tus derechos

Puedes ejercer estos derechos escribiendo a la dirección de contacto del [aviso legal](/aviso-legal). Si usas la API, algunos también están disponibles directamente:

| Derecho                 | Cómo                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Acceso (art. 15)        | Por email, o con `GET /api/me/export`, que devuelve tu cuenta, tu expediente y tus conversaciones con sus mensajes |
| Rectificación (art. 16) | Por email                                                                                                          |
| Supresión (art. 17)     | Por email, o con `DELETE /api/me/account` (ver sección 6)                                                          |
| Limitación (art. 18)    | Por email                                                                                                          |
| Portabilidad (art. 20)  | `GET /api/me/export`, en formato JSON                                                                              |
| Oposición (art. 21)     | Por email. En especial, a la revisión humana (sección 5) y a las trazas técnicas                                   |

Si crees que no hemos atendido bien tu solicitud, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).

## 9. Cookies

Lexia usa una única cookie de sesión, estrictamente necesaria para mantenerte identificado. No usa cookies de análisis, publicidad ni seguimiento, así que no necesita tu consentimiento para ellas.

## 10. Menores

Lexia no está dirigida a menores de 18 años.

## 11. Cambios

Si esta política cambia de forma relevante, se te avisará por email. La versión y la fecha están al principio del documento, y tu cuenta guarda qué versión aceptaste.

- **1.1 (8 de diciembre de 2026):** plazos de conservación (trazas técnicas 90 días, registro de auditoría 1 año), borrado automático diario y borrado de archivos y trazas al borrar la cuenta.
- **1.0 (8 de diciembre de 2026):** primera versión.
