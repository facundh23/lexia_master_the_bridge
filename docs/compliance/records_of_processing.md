# Registro de Actividades de Tratamiento — Lexia

**Responsable:** Facundo Herrera (facundhfed@gmail.com)  
**Marco legal:** RGPD Art. 30  
**Versión:** 1.1  
**Fecha:** 2026-12-08 (v1.0: 2026-12-08; v0.1.0: 2026-05-14)

## Actividades de tratamiento

Coherente con `docs/legal/privacy_policy.md` v1.1 y `docs/compliance/dpia.md` v1.3. Los plazos los aplica una purga diaria (SPEC 07). El único destinatario externo en la configuración por defecto es Anthropic (EE. UU., cláusulas contractuales tipo); ver `docs/compliance/subprocessors.md`.

### 1. Gestión de cuentas de usuario

| Campo                          | Detalle                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Finalidad                      | Autenticación, gestión de acceso y prueba de la aceptación de los términos y la política       |
| Base jurídica                  | Ejecución del contrato (art. 6.1.b RGPD)                                                       |
| Categorías de datos            | Email, nombre, contraseña (hash), fecha de registro, fecha y versión de la aceptación legal    |
| Categorías de afectados        | Usuarios registrados (mayores de 18)                                                           |
| Destinatarios                  | Ninguno                                                                                        |
| Transferencias internacionales | No                                                                                             |
| Plazo de supresión             | Hasta la eliminación de la cuenta                                                              |
| Medidas técnicas               | Hash de contraseña (Better Auth), comprobación HIBP, HTTPS, sesiones con expiración, audit log |

### 2. Sesiones

| Campo               | Detalle                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Finalidad           | Mantener la sesión y detectar accesos indebidos                                                                  |
| Base jurídica       | Interés legítimo en la seguridad (art. 6.1.f RGPD)                                                               |
| Categorías de datos | Dirección IP y user-agent (tabla `sessions` de Better Auth)                                                      |
| Plazo de supresión  | Al cerrar sesión o caducar (7 días); las caducadas se borran al día siguiente; en todo caso, al borrar la cuenta |

### 3. Procesamiento de consultas (chat, simulacro CCSE y canal MCP)

| Campo                          | Detalle                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Finalidad                      | Responder consultas informativas sobre la nacionalidad por residencia y practicar el CCSE                    |
| Base jurídica                  | Ejecución del contrato (art. 6.1.b RGPD)                                                                     |
| Categorías de datos            | Texto libre, historial de la conversación, datos del expediente, respuestas del simulacro, consumo de tokens |
| Posibles categorías especiales | No se solicitan. Si aparecen de forma incidental, se minimizan antes de enviar el mensaje al modelo          |
| Categorías de afectados        | Usuarios autenticados y profesionales verificados                                                            |
| Destinatarios                  | Anthropic (modelo de lenguaje), con el mensaje ya redactado                                                  |
| Transferencias internacionales | EE. UU. — cláusulas contractuales tipo                                                                       |
| Plazo de supresión             | Hasta la eliminación de la cuenta (borrado en cascada)                                                       |
| Medidas técnicas               | Guardrails de entrada y salida, cifrado AES-256-GCM del expediente, marca `aiGenerated` (AI Act art. 50.2)   |

### 4. Documentos subidos por la API

| Campo               | Detalle                                                                            |
| ------------------- | ---------------------------------------------------------------------------------- |
| Finalidad           | Usarlos como contexto (RAG) en las consultas del propio usuario                    |
| Base jurídica       | Ejecución del contrato (art. 6.1.b RGPD)                                           |
| Categorías de datos | Archivos PDF/DOCX (pueden contener PII), nombre cifrado y texto indexado           |
| Almacenamiento      | MinIO y Chroma (infraestructura propia)                                            |
| Plazo de supresión  | Hasta la eliminación de la cuenta: registro, archivo en MinIO y vectores en Chroma |
| Medidas técnicas    | Sanitización antes de indexar, ACL por usuario en Chroma                           |

### 5. Audit log

| Campo               | Detalle                                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Finalidad           | Seguridad, detección de incidentes y trazabilidad                                                                            |
| Base jurídica       | Interés legítimo en la seguridad (art. 6.1.f) y art. 32 RGPD                                                                 |
| Categorías de datos | actor_id (identificador interno), acción, fecha, trace_id y detalles; sin el texto de las consultas bloqueadas. No guarda IP |
| Plazo de supresión  | 1 año desde el evento, también tras borrar la cuenta                                                                         |
| Medidas técnicas    | Solo inserción desde la aplicación, acceso restringido                                                                       |

### 6. Trazas técnicas (Langfuse, instalado en la infraestructura propia)

| Campo               | Detalle                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| Finalidad           | Medir la calidad y depurar errores                                      |
| Base jurídica       | Interés legítimo en la calidad del servicio (art. 6.1.f RGPD)           |
| Categorías de datos | Identificador interno, consulta ya redactada, respuesta, ruta y tiempos |
| Plazo de supresión  | 90 días; al borrar la cuenta se borran todas las del usuario            |

### 7. Revisión humana de cálculos de elegibilidad (SPEC 04)

| Campo                   | Detalle                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Finalidad               | Que una persona revise un cálculo de elegibilidad que puede estar mal (residencia irregular, supuestos del art. 22.2 CC no comprobables) |
| Base jurídica           | Interés legítimo (art. 6.1.f RGPD), con derecho de oposición informado en la política; ponderación en la DPIA                            |
| Categorías de datos     | Solicitud (usuario, conversación, motivo, estado, fechas) y la conversación completa, que puede contener PII sin redactar                |
| Categorías de afectados | Usuarios autenticados que consultan su elegibilidad                                                                                      |
| Destinatarios           | Personal de Lexia con rol admin. No se comparte con terceros ni con profesionales externos                                               |
| Plazo de supresión      | Hasta la eliminación de la cuenta (borrado en cascada)                                                                                   |
| Medidas técnicas        | Acceso solo por solicitud, audit log de cada lectura y cambio de estado, rol admin restringido                                           |

### 8. Verificación de profesionales (canal MCP)

| Campo               | Detalle                                                               |
| ------------------- | --------------------------------------------------------------------- |
| Finalidad           | Comprobar la colegiación antes de dar acceso al canal profesional     |
| Base jurídica       | Ejecución del contrato con el profesional (art. 6.1.b RGPD)           |
| Categorías de datos | Número de colegiación, colegio profesional, estado de la verificación |
| Plazo de supresión  | Hasta la eliminación de la cuenta                                     |

## ¿Hace falta DPIA?

Sí: se tratan datos migratorios de una audiencia vulnerable y pueden aparecer datos del art. 9 RGPD de forma incidental. Ver `docs/compliance/dpia.md`.
