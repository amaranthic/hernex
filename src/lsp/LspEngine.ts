/**
 * @fileoverview High-level LSP Engine — clean async API over LspProcessPool.
 *
 * Products (greg, etc.) import this directly and build their own tools:
 * ```typescript
 * import { LspEngine } from "@amaranthic/hernex";
 * const engine = new LspEngine({ servers: {...}, workingDirectory: "/path" });
 * await engine.initialize();
 * const hover = await engine.hover({ filePath: "src/x.ts", line: 10, character: 5 });
 * ```
 *
 * @packageDocumentation
 */

import { resolve } from "node:path";
import { LspProcessPool } from "./LspProcessPool.js";
import type { LspServersConfig, LspRequestOptions } from "./types.js";
import {
  formatDiagnostics,
  formatHover,
  formatLocations,
  formatDocumentSymbols,
  formatWorkspaceSymbols,
} from "./formatters.js";
import type { LspDiagnostic } from "./types.js";

export interface LspEngineConfig {
  /** Named server configurations */
  servers: LspServersConfig;
  /** Workspace root (absolute path) */
  workingDirectory: string;
  /** Default request timeout in ms */
  timeoutMs?: number;
}

export interface HoverParams {
  filePath: string;
  line: number; // 1-based
  character: number; // 1-based
}

export interface DefinitionParams {
  filePath: string;
  line: number;
  character: number;
}

export interface ImplementationParams {
  filePath: string;
  line: number;
  character: number;
}

export interface ReferencesParams {
  filePath: string;
  line: number;
  character: number;
}

export interface DocumentSymbolParams {
  filePath: string;
}

export interface WorkspaceSymbolParams {
  query?: string;
}

export interface DiagnosticsParams {
  filePath: string;
}

export type LspEngineResult<T> =
  { ok: true; data: T; raw: unknown } | { ok: false; error: string };

/**
 * High-level LSP Engine wrapping LspProcessPool.
 * Provides clean async methods with 1-based positions and automatic formatting.
 */
export class LspEngine {
  private readonly pool: LspProcessPool;
  private readonly workingDirectory: string;
  private readonly defaultTimeoutMs: number;
  private readonly _dummyFilePath: string;
  private initialized = false;

  constructor(config: LspEngineConfig) {
    this.workingDirectory = config.workingDirectory;
    this.defaultTimeoutMs = config.timeoutMs ?? 10_000;
    this.pool = new LspProcessPool(config.servers);
    // Pick a dummy file path with a matching extension for workspace-wide ops
    // (workspaceSymbol) that don't target a specific file.
    const firstExt = Object.values(config.servers)
      .flatMap((c) => c.extensions)
      .find((e) => e.startsWith("."));
    this._dummyFilePath = `dummy${firstExt ?? ".txt"}`;
  }

  /** Initialize all servers (lazy — actually spawns on first request) */
  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
  }

  /** Shutdown all server processes */
  async shutdown(): Promise<void> {
    await this.pool.dispose();
    this.initialized = false;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Feature Methods (return formatted markdown by default)
  // ─────────────────────────────────────────────────────────────────────────────

  async hover(params: HoverParams): Promise<LspEngineResult<string>> {
    return this._request("hover", params, (data) => formatHover(data));
  }

  async definition(params: DefinitionParams): Promise<LspEngineResult<string>> {
    return this._request("goToDefinition", params, (data) =>
      formatLocations(data, "Definition", this.workingDirectory),
    );
  }

  async implementation(
    params: ImplementationParams,
  ): Promise<LspEngineResult<string>> {
    return this._request("goToImplementation", params, (data) =>
      formatLocations(data, "Implementation", this.workingDirectory),
    );
  }

  async references(params: ReferencesParams): Promise<LspEngineResult<string>> {
    return this._request("findReferences", params, (data) =>
      formatLocations(data, "References", this.workingDirectory),
    );
  }

  async documentSymbol(
    params: DocumentSymbolParams,
  ): Promise<LspEngineResult<string>> {
    return this._request("documentSymbol", params, (data) =>
      formatDocumentSymbols(data),
    );
  }

  async workspaceSymbol(
    params: WorkspaceSymbolParams,
  ): Promise<LspEngineResult<string>> {
    return this._requestWorkspaceSymbol(params, (data) =>
      formatWorkspaceSymbols(data, this.workingDirectory),
    );
  }

  async diagnostics(
    params: DiagnosticsParams,
  ): Promise<LspEngineResult<string>> {
    return this._request("diagnostics", params, (data) =>
      formatDiagnostics(
        data as LspDiagnostic[],
        this._resolvePath(params.filePath),
      ),
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Raw Methods (return raw LSP data for custom formatting)
  // ─────────────────────────────────────────────────────────────────────────────

  async hoverRaw(params: HoverParams): Promise<LspEngineResult<unknown>> {
    return this._requestRaw("hover", params);
  }

  async definitionRaw(
    params: DefinitionParams,
  ): Promise<LspEngineResult<unknown>> {
    return this._requestRaw("goToDefinition", params);
  }

  async implementationRaw(
    params: ImplementationParams,
  ): Promise<LspEngineResult<unknown>> {
    return this._requestRaw("goToImplementation", params);
  }

  async referencesRaw(
    params: ReferencesParams,
  ): Promise<LspEngineResult<unknown>> {
    return this._requestRaw("findReferences", params);
  }

  async documentSymbolRaw(
    params: DocumentSymbolParams,
  ): Promise<LspEngineResult<unknown>> {
    return this._requestRaw("documentSymbol", params);
  }

  async workspaceSymbolRaw(
    params: WorkspaceSymbolParams,
  ): Promise<LspEngineResult<unknown>> {
    return this._requestWorkspaceSymbolRaw(params);
  }

  async diagnosticsRaw(
    params: DiagnosticsParams,
  ): Promise<LspEngineResult<LspDiagnostic[]>> {
    return this._requestRaw("diagnostics", params) as Promise<
      LspEngineResult<LspDiagnostic[]>
    >;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Internals
  // ─────────────────────────────────────────────────────────────────────────────

  private _resolvePath(filePath: string): string {
    return resolve(this.workingDirectory, filePath);
  }

  private _toRequestOptions(
    op: LspRequestOptions["operation"],
    filePath: string,
    line?: number,
    character?: number,
    query?: string,
  ): LspRequestOptions {
    const absPath = this._resolvePath(filePath);
    return {
      operation: op,
      filePath: absPath,
      line,
      character,
      query,
      timeoutMs: this.defaultTimeoutMs,
    };
  }

  private async _request(
    operation: LspRequestOptions["operation"],
    params: {
      filePath: string;
      line?: number;
      character?: number;
      query?: string;
    },
    format: (raw: unknown) => string,
  ): Promise<LspEngineResult<string>> {
    const options = this._toRequestOptions(
      operation,
      params.filePath,
      params.line,
      params.character,
      params.query,
    );
    const result = await this.pool.request(options, this.workingDirectory);

    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    try {
      const formatted = format(result.data);
      return { ok: true, data: formatted, raw: result.data };
    } catch (e) {
      return {
        ok: false,
        error: `Format error: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }

  private async _requestWorkspaceSymbol(
    params: WorkspaceSymbolParams,
    format: (raw: unknown) => string,
  ): Promise<LspEngineResult<string>> {
    const options = this._toRequestOptions(
      "workspaceSymbol",
      this._dummyFilePath,
      undefined,
      undefined,
      params.query,
    );
    const result = await this.pool.request(options, this.workingDirectory);

    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    try {
      const formatted = format(result.data);
      return { ok: true, data: formatted, raw: result.data };
    } catch (e) {
      return {
        ok: false,
        error: `Format error: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }

  private async _requestWorkspaceSymbolRaw(
    params: WorkspaceSymbolParams,
  ): Promise<LspEngineResult<unknown>> {
    const options = this._toRequestOptions(
      "workspaceSymbol",
      this._dummyFilePath,
      undefined,
      undefined,
      params.query,
    );
    const result = await this.pool.request(options, this.workingDirectory);

    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    return { ok: true, data: result.data, raw: result.data };
  }

  private async _requestRaw(
    operation: LspRequestOptions["operation"],
    params: {
      filePath: string;
      line?: number;
      character?: number;
      query?: string;
    },
  ): Promise<LspEngineResult<unknown>> {
    const options = this._toRequestOptions(
      operation,
      params.filePath,
      params.line,
      params.character,
      params.query,
    );
    const result = await this.pool.request(options, this.workingDirectory);

    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    return { ok: true, data: result.data, raw: result.data };
  }
}
