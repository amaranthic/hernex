/**
 * @fileoverview Public barrel for the `src/lsp/` subsystem.
 *
 * Exports the LspEngine (high-level API) and core types/formatters.
 * Products (greg, etc.) build their own tools on top of LspEngine.
 *
 * @packageDocumentation
 */

export type {
  LspServerConfig,
  LspServersConfig,
  LspOperation,
  LspRequestOptions,
  LspDiagnostic,
  LspDiagnosticSeverityValue,
  LspPoolResult,
} from "./types.js";

export { LspDiagnosticSeverity } from "./types.js";
export { LspProcessPool } from "./LspProcessPool.js";
export { LspEngine, type LspEngineConfig } from "./LspEngine.js";
export type {
  HoverParams,
  DefinitionParams,
  ImplementationParams,
  ReferencesParams,
  DocumentSymbolParams,
  WorkspaceSymbolParams,
  DiagnosticsParams,
  LspEngineResult,
} from "./LspEngine.js";
export {
  formatDiagnostics,
  formatHover,
  formatLocations,
  formatDocumentSymbols,
  formatWorkspaceSymbols,
} from "./formatters.js";
