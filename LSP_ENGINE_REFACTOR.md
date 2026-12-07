# LSP Engine Refactor — In-Repo, First-Class Export

## Goal

Transform `src/lsp` into a **production-grade LSP Engine** that:

- Is exported from `src/index.ts` (consumers: `import { LspEngine, ... } from "@amaranthic/hernex"`)
- Is **not** an `AgentTool` — it's a library/engine for direct use
- Products like **greg** use it natively: `const engine = new LspEngine({...})`
- Replaces `LspTool` (remove the tool wrapper)

---

## New `src/lsp` Structure

```
src/lsp/
├── index.ts                    # Public barrel — exports from here go to root index.ts
├── engine/
│   ├── LspEngine.ts            # MAIN ENTRY: High-level orchestration
│   ├── DocumentManager.ts      # Document sync, caching, version tracking
│   ├── WorkspaceManager.ts     # Multi-root, file watching, project detection
│   ├── CapabilityRegistry.ts   # Server capability negotiation + routing
│   ├── ServerManager.ts        # Process lifecycle (spawn, restart, teardown)
│   └── index.ts
├── client/
│   ├── LspClient.ts            # Low-level JSON-RPC client (vscode-jsonrpc)
│   ├── LspProcessPool.ts       # Pool per (server, workspaceRoot) — lazy, idle timeout
│   └── index.ts
├── features/
│   ├── diagnostics.ts          # Diagnostics feature (push + pull)
│   ├── hover.ts                # Hover
│   ├── definition.ts           # Go-to-definition
│   ├── implementation.ts       # Go-to-implementation
│   ├── references.ts           # Find references
│   ├── documentSymbol.ts       # Document symbols
│   ├── workspaceSymbol.ts      # Workspace symbols
│   ├── completion.ts           # NEW: Completion + resolve
│   ├── codeAction.ts           # NEW: Code actions (quick fixes)
│   ├── rename.ts               # NEW: Rename refactoring
│   ├── formatting.ts           # NEW: Formatting (doc + range)
│   ├── semanticTokens.ts       # NEW: Semantic tokens
│   ├── inlayHints.ts           # NEW: Inlay hints
│   └── index.ts
├── formatters/
│   ├── formatDiagnostics.ts
│   ├── formatHover.ts
│   ├── formatLocations.ts
│   ├── formatSymbols.ts
│   ├── formatCompletion.ts     # NEW
│   ├── formatCodeActions.ts    # NEW
│   └── index.ts
├── types/
│   ├── config.ts               # ServerConfig, EngineConfig, FeatureConfig
│   ├── requests.ts             # Feature request/response types
│   ├── results.ts              # Normalized result types
│   ├── protocol.ts             # LSP protocol type re-exports
│   └── index.ts
└── utils/
    ├── uri.ts                  # URI <-> path conversion
    ├── position.ts             # 0-based <-> 1-based conversion
    └── index.ts
```

---

## Public API (Exported from `src/index.ts`)

```typescript
// src/index.ts additions:
// Core Engine
export { LspEngine } from "./lsp/engine/LspEngine.js";
export { DocumentManager } from "./lsp/engine/DocumentManager.js";
export { WorkspaceManager } from "./lsp/engine/WorkspaceManager.js";
export { CapabilityRegistry } from "./lsp/engine/CapabilityRegistry.js";
export { ServerManager } from "./lsp/engine/ServerManager.js";

// Client/Pool (advanced)
export { LspClient } from "./lsp/client/LspClient.js";
export { LspProcessPool } from "./lsp/client/LspProcessPool.js";

// Features (direct usage)
export { provideHover } from "./lsp/features/hover.js";
export { provideDefinition } from "./lsp/features/definition.js";
export { provideImplementation } from "./lsp/features/implementation.js";
export { provideReferences } from "./lsp/features/references.js";
export { provideDocumentSymbols } from "./lsp/features/documentSymbol.js";
export { provideWorkspaceSymbols } from "./lsp/features/workspaceSymbol.js";
export { provideDiagnostics } from "./lsp/features/diagnostics.js";
export { provideCompletion } from "./lsp/features/completion.js";
export { provideCodeActions } from "./lsp/features/codeAction.js";
export { provideRename } from "./lsp/features/rename.js";
export { provideFormatting } from "./lsp/features/formatting.js";
export { provideSemanticTokens } from "./lsp/features/semanticTokens.js";
export { provideInlayHints } from "./lsp/features/inlayHints.js";

// Formatters
export { formatDiagnostics } from "./lsp/formatters/formatDiagnostics.js";
export { formatHover } from "./lsp/formatters/formatHover.js";
export { formatLocations } from "./lsp/formatters/formatLocations.js";
export { formatSymbols } from "./lsp/formatters/formatSymbols.js";
export { formatCompletion } from "./lsp/formatters/formatCompletion.js";
export { formatCodeActions } from "./lsp/formatters/formatCodeActions.js";

// Types
export type {
  LspEngineConfig,
  ServerConfig,
  WorkspaceConfig,
  FeatureRequest,
  FeatureResult,
  HoverParams,
  HoverResult,
  DefinitionParams,
  DefinitionResult,
  // ... all feature types
} from "./lsp/types/index.js";

export {
  LspDiagnosticSeverity,
  type LspDiagnostic,
  type Position,
  type Range,
  type Location,
} from "./lsp/types/protocol.js";
```

---

## Core Engine: `LspEngine`

```typescript
// src/lsp/engine/LspEngine.ts

export interface LspEngineConfig {
  /** Workspace roots (multi-root supported) */
  workspaceRoots: string[];
  /** Server configurations */
  servers: readonly ServerConfig[];
  /** Global idle timeout for servers (default: 300_000) */
  idleTimeoutMs?: number;
  /** Max restart attempts per server (default: 3) */
  maxRestarts?: number;
  /** Enable background indexing on startup */
  indexOnStart?: boolean;
  /** Custom language providers */
  languageProviders?: LanguageProvider[];
}

export interface ServerConfig {
  /** Unique identifier */
  name: string;
  /** Command to spawn */
  command: string;
  /** Arguments (usually ["--stdio"]) */
  args?: readonly string[];
  /** Languages this server handles */
  languages: readonly string[];
  /** File extensions (for fallback language detection) */
  extensions?: readonly string[];
  /** Optional initialization options */
  initializationOptions?: Record<string, unknown>;
  /** Per-server idle timeout override */
  idleTimeoutMs?: number;
  /** Per-server max restarts override */
  maxRestarts?: number;
  /** Additional env vars (merged with sanitized base) */
  env?: Record<string, string>;
}

export class LspEngine {
  public readonly documentManager: DocumentManager;
  public readonly workspaceManager: WorkspaceManager;
  public readonly capabilityRegistry: CapabilityRegistry;
  public readonly serverManager: ServerManager;

  constructor(config: LspEngineConfig) { ... }

  /** Start all configured servers */
  async initialize(): Promise<void> { ... }

  /** Shutdown all servers */
  async shutdown(): Promise<void> { ... }

  // ── High-level Feature API (routes to correct server) ──

  async hover(params: HoverParams): Promise<HoverResult> { ... }
  async definition(params: DefinitionParams): Promise<DefinitionResult> { ... }
  async implementation(params: ImplementationParams): Promise<ImplementationResult> { ... }
  async references(params: ReferencesParams): Promise<ReferencesResult> { ... }
  async documentSymbol(params: DocumentSymbolParams): Promise<DocumentSymbolResult> { ... }
  async workspaceSymbol(params: WorkspaceSymbolParams): Promise<WorkspaceSymbolResult> { ... }
  async diagnostics(params: DiagnosticsParams): Promise<DiagnosticsResult> { ... }
  async completion(params: CompletionParams): Promise<CompletionResult> { ... }
  async codeAction(params: CodeActionParams): Promise<CodeActionResult> { ... }
  async rename(params: RenameParams): Promise<RenameResult> { ... }
  async formatting(params: FormattingParams): Promise<FormattingResult> { ... }
  async semanticTokens(params: SemanticTokensParams): Promise<SemanticTokensResult> { ... }
  async inlayHints(params: InlayHintsParams): Promise<InlayHintsResult> { ... }

  // ── Document Sync (call these when files change) ──

  openDocument(uri: string, languageId: string, text: string, version: number): void
  changeDocument(uri: string, edits: TextEdit[], version: number): void
  closeDocument(uri: string): void
  saveDocument(uri: string): void

  // ── Workspace Management ──

  addWorkspaceRoot(root: string): void
  removeWorkspaceRoot(root: string): void
  getWorkspaceRoots(): string[]

  // ── Capability Queries ──

  getCapabilities(uri: string): ServerCapabilities | undefined
  supports(uri: string, capability: keyof ServerCapabilities): boolean

  // ── Server Management ──

  getServer(name: string): ServerHandle | undefined
  listServers(): ServerHandle[]
}
```

---

## Feature Module Pattern

```typescript
// src/lsp/features/hover.ts

export interface HoverParams {
  uri: string;
  position: Position; // 0-based (internal), LspEngine converts
}

export interface HoverResult {
  contents: MarkupContent | MarkupContent[];
  range?: Range;
}

export async function provideHover(
  engine: LspEngine,
  params: HoverParams,
): Promise<HoverResult> {
  const server = engine.capabilityRegistry.getServerForFeature(
    params.uri,
    "hover",
  );
  if (!server) throw new Error("No server supports hover for this file");
  return server.client.sendRequest("textDocument/hover", {
    textDocument: { uri: params.uri },
    position: params.position,
  });
}
```

---

## Greg/Consumer Usage

```typescript
// In greg or any product
import { LspEngine, formatHover, formatDiagnostics } from "@amaranthic/hernex";

const engine = new LspEngine({
  workspaceRoots: ["/home/user/project"],
  servers: [
    {
      name: "typescript",
      command: "typescript-language-server",
      args: ["--stdio"],
      languages: [
        "typescript",
        "javascript",
        "typescriptreact",
        "javascriptreact",
      ],
      extensions: [".ts", ".tsx", ".js", ".jsx"],
    },
    {
      name: "rust",
      command: "rust-analyzer",
      languages: ["rust"],
      extensions: [".rs"],
    },
  ],
  indexOnStart: true,
});

await engine.initialize();

// Direct feature calls
const hover = await engine.hover({
  uri: "file:///home/user/project/src/index.ts",
  position: { line: 10, character: 5 }, // 0-based
});

console.log(formatHover(hover));

// Document sync (call from file watcher/editor)
engine.openDocument(uri, "typescript", text, 1);
engine.changeDocument(uri, [{ range, newText }], 2);

// Diagnostics (pull or subscribe to push)
const diags = await engine.diagnostics({ uri });
console.log(formatDiagnostics(diags.items, uri));

await engine.shutdown();
```

---

## Integration with Hernex Agent (Optional Hook)

Products that want agent integration can build a hook:

```typescript
// In greg's codebase (not in hernex)
import { LspEngine } from "@amaranthic/hernex";
import type { AgentHooks } from "@amaranthic/hernex";

export function createLspAgentHook(engine: LspEngine): AgentHooks {
  return {
    onBeforeTurn: async ({ turnIndex, userPrompt }) => {
      // Could inject workspace context
      return {};
    },
    onAuthorizeTool: async ({ toolName, parameters }) => {
      if (toolName === "lsp") {
        // Route to engine
        const result = await engine[parameters.operation](parameters);
        return { decision: "allow", updatedResult: result };
      }
      return { decision: "allow" };
    },
    onAfterTurn: async ({ turnIndex, finishReason }) => {
      // Refresh diagnostics?
    },
  };
}
```

---

## What Gets Removed

| Remove                                             | Reason                                      |
| -------------------------------------------------- | ------------------------------------------- |
| `src/tools/LspTool.ts`                             | Tool wrapper — not needed, engine is direct |
| `lspDescription` from `prompts.ts`                 | Prompt for tool — engine has no prompt      |
| `lspInputSchema`, `LspInput` from `tools/index.ts` | Zod schema for tool input                   |
| `LspTool` export from `tools/index.ts`             | Not a tool anymore                          |

---

## Migration from Current `LspTool`

```typescript
// OLD (hernex 0.9.x)
import { LspTool } from "@amaranthic/hernex";
const tool = new LspTool({ servers: {...} });
const result = await tool.execute({ operation: "hover", filePath: "x.ts", line: 1, character: 1 }, ctx);

// NEW (hernex 1.0)
import { LspEngine, formatHover } from "@amaranthic/hernex";
const engine = new LspEngine({ workspaceRoots: [cwd], servers: [...] });
await engine.initialize();
const result = await engine.hover({ uri: fileUrl, position: { line: 0, character: 0 } });
const markdown = formatHover(result);
```

---

## Implementation Steps

| Step | Files                                                      | Description                            |
| ---- | ---------------------------------------------------------- | -------------------------------------- |
| 1    | `types/config.ts`, `types/requests.ts`, `types/results.ts` | New type definitions                   |
| 2    | `client/LspClient.ts`, `client/LspProcessPool.ts`          | Refactor existing (minimal changes)    |
| 3    | `engine/ServerManager.ts`                                  | Extract process management from pool   |
| 4    | `engine/DocumentManager.ts`                                | New — document sync + caching          |
| 5    | `engine/WorkspaceManager.ts`                               | New — multi-root + project detection   |
| 6    | `engine/CapabilityRegistry.ts`                             | New — capability negotiation + routing |
| 7    | `engine/LspEngine.ts`                                      | New — main orchestration class         |
| 8    | `features/*.ts`                                            | One per feature (7 existing + 6 new)   |
| 9    | `formatters/*.ts`                                          | Refactor existing + new formatters     |
| 10   | `utils/uri.ts`, `utils/position.ts`                        | Helpers                                |
| 11   | `lsp/index.ts`                                             | Public barrel                          |
| 12   | `src/index.ts`                                             | Export LSP engine types/classes        |
| 13   | Remove `LspTool.ts`, update `tools/index.ts`, `prompts.ts` | Cleanup                                |

---

## Benefits

1. **First-class citizen** — LSP engine exported from root, not buried in tools
2. **Agent-native** — Async, cancellable, composable, no tool wrapper overhead
3. **Greg-ready** — `import { LspEngine } from "@amaranthic/hernex"` and go
4. **Full LSP coverage** — 13 features vs 7 today
5. **Proper document sync** — Incremental `didChange`, version tracking
6. **Multi-root workspaces** — Monorepo support
7. **Capability-aware** — Routes to servers that actually support the feature
8. **Background indexing** — Startup indexing, symbol cache
9. **No framework coupling** — Pure TS, usable anywhere
