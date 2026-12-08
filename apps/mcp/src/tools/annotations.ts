import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';

/**
 * Las tres tools solo consultan el corpus y las reglas de Lexia. Escriben en el audit log y suman
 * tokens al presupuesto, pero eso no cambia nada que el cliente vea: para MCP son de solo lectura.
 */
export const READ_ONLY_TOOL: ToolAnnotations = {
  readOnlyHint: true,
  openWorldHint: false,
};
