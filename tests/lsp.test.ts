/**
 * @fileoverview Unit tests for LspEngine — the high-level LSP engine API.
 *
 * Tests the LspEngine class (not LspTool — that was removed).
 * Products like greg build their own tools on top of LspEngine.
 */

import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { LspEngine } from "../src/index.js";

function makeMockLspServer(scriptContent: string): string {
  const dir = tmpdir();
  const name = `mock-lsp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const scriptPath = join(dir, `${name}.js`);
  writeFileSync(scriptPath, scriptContent, "utf-8");
  return scriptPath;
}

function makeMockServerScript(handlers: Record<string, unknown>): string {
  const handlerEntries = Object.entries(handlers)
    .map(([method, result]) => {
      const resultStr = JSON.stringify(result);
      return `    if (body.method === "${method}") { sendMsg({ jsonrpc: "2.0", id: body.id, result: ${resultStr} }); }`;
    })
    .join("\n");

  return `
let buf = Buffer.alloc(0);
function sendMsg(msg) {
  const body = JSON.stringify(msg);
  process.stdout.write("Content-Length: " + Buffer.byteLength(body, "utf8") + "\\r\\n\\r\\n" + body);
}
process.stdin.on("data", chunk => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf("\\r\\n\\r\\n");
    if (idx === -1) break;
    const header = buf.slice(0, idx).toString("ascii");
    const m = /content-length:\\s*(\\d+)/i.exec(header);
    if (!m) { buf = Buffer.alloc(0); break; }
    const len = parseInt(m[1], 10);
    const bodyStart = idx + 4;
    if (buf.length < bodyStart + len) break;
    const body = JSON.parse(buf.slice(bodyStart, bodyStart + len).toString("utf8"));
    buf = buf.slice(bodyStart + len);
${handlerEntries}
  }
});
`;
}

describe("LspEngine", () => {
  it("constructs with servers and workingDirectory", () => {
    const engine = new LspEngine({
      servers: {
        mock: {
          command: "node",
          extensions: [".mock"],
        },
      },
      workingDirectory: "/tmp/test",
    });
    expect(engine).toBeInstanceOf(LspEngine);
  });

  it("initializes and shuts down without error", async () => {
    const engine = new LspEngine({
      servers: {
        mock: {
          command: "node",
          extensions: [".mock"],
        },
      },
      workingDirectory: "/tmp/test",
    });
    await engine.initialize();
    await engine.shutdown();
  });

  it("hover returns formatted result against mock server", async () => {
    const testDir = join(tmpdir(), `hernex-lsp-test-${Date.now()}`);
    mkdirSync(testDir, { recursive: true });

    const scriptPath = makeMockLspServer(
      makeMockServerScript({
        initialize: { capabilities: { hoverProvider: true } },
        "textDocument/hover": {
          contents: { kind: "plaintext", value: "string" },
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: 6 },
          },
        },
        shutdown: null,
      }),
    );

    const targetFile = join(testDir, "main.mock");
    writeFileSync(targetFile, "const x = 42;", "utf-8");

    const engine = new LspEngine({
      servers: {
        mock: {
          command: "node",
          args: [scriptPath],
          extensions: [".mock"],
        },
      },
      workingDirectory: testDir,
    });

    await engine.initialize();

    const result = await engine.hover({
      filePath: "main.mock",
      line: 1,
      character: 1,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toContain("**Hover**");
    }

    await engine.shutdown();
    rmSync(testDir, { recursive: true, force: true });
  });

  it("hoverRaw returns raw LSP data", async () => {
    const testDir = join(tmpdir(), `hernex-lsp-raw-${Date.now()}`);
    mkdirSync(testDir, { recursive: true });

    const scriptPath = makeMockLspServer(
      makeMockServerScript({
        initialize: { capabilities: { hoverProvider: true } },
        "textDocument/hover": {
          contents: { kind: "plaintext", value: "raw data" },
        },
        shutdown: null,
      }),
    );

    const targetFile = join(testDir, "main.mock");
    writeFileSync(targetFile, "const x = 1;", "utf-8");

    const engine = new LspEngine({
      servers: {
        mock: {
          command: "node",
          args: [scriptPath],
          extensions: [".mock"],
        },
      },
      workingDirectory: testDir,
    });

    await engine.initialize();

    const result = await engine.hoverRaw({
      filePath: "main.mock",
      line: 1,
      character: 1,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toBeDefined();
    }

    await engine.shutdown();
    rmSync(testDir, { recursive: true, force: true });
  });

  it("diagnostics returns formatted diagnostics", async () => {
    const testDir = join(tmpdir(), `hernex-lsp-diag-${Date.now()}`);
    mkdirSync(testDir, { recursive: true });

    // Custom mock server that sends publishDiagnostics on didSave
    const diagScript = `
let buf = Buffer.alloc(0);
function sendMsg(msg) {
  const body = JSON.stringify(msg);
  process.stdout.write("Content-Length: " + Buffer.byteLength(body, "utf8") + "\\r\\n\\r\\n" + body);
}
process.stdin.on("data", chunk => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf("\\r\\n\\r\\n");
    if (idx === -1) break;
    const header = buf.slice(0, idx).toString("ascii");
    const m = /content-length:\\s*(\\d+)/i.exec(header);
    if (!m) { buf = Buffer.alloc(0); break; }
    const len = parseInt(m[1], 10);
    const bodyStart = idx + 4;
    if (buf.length < bodyStart + len) break;
    const body = JSON.parse(buf.slice(bodyStart, bodyStart + len).toString("utf8"));
    buf = buf.slice(bodyStart + len);
    if (body.method === "initialize") { sendMsg({ jsonrpc: "2.0", id: body.id, result: { capabilities: {} } }); }
    if (body.method === "textDocument/didSave") {
      sendMsg({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: {
        uri: "file://${testDir.replace(/\//g, "/")}/error.mock",
        diagnostics: [{ severity: 1, message: "Error message", source: "ts", code: 1234, range: { start: { line: 4, character: 2 }, end: { line: 4, character: 10 } } }]
      } });
    }
    if (body.method === "shutdown") { sendMsg({ jsonrpc: "2.0", id: body.id, result: null }); }
  }
});
`;
    const scriptPath = makeMockLspServer(diagScript);

    const targetFile = join(testDir, "error.mock");
    writeFileSync(targetFile, "let a = 123;", "utf-8");

    const engine = new LspEngine({
      servers: {
        mock: {
          command: "node",
          args: [scriptPath],
          extensions: [".mock"],
        },
      },
      workingDirectory: testDir,
    });

    await engine.initialize();

    const result = await engine.diagnostics({
      filePath: "error.mock",
    });

    expect(result.ok).toBe(true);

    await engine.shutdown();
    rmSync(testDir, { recursive: true, force: true });
  });

  it("workspaceSymbol does not require filePath", async () => {
    const testDir = join(tmpdir(), `hernex-lsp-ws-${Date.now()}`);
    mkdirSync(testDir, { recursive: true });

    const scriptPath = makeMockLspServer(
      makeMockServerScript({
        initialize: { capabilities: { workspaceSymbolProvider: true } },
        "workspace/symbol": [
          {
            name: "MyClass",
            kind: 5,
            location: {
              uri: "file:///workspace/app.mock",
              range: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 8 },
              },
            },
          },
        ],
        shutdown: null,
      }),
    );

    // Create the dummy file the engine uses for workspace-wide ops
    writeFileSync(join(testDir, "dummy.mock"), "", "utf-8");

    const engine = new LspEngine({
      servers: {
        mock: {
          command: "node",
          args: [scriptPath],
          extensions: [".mock"],
        },
      },
      workingDirectory: testDir,
    });

    await engine.initialize();

    const result = await engine.workspaceSymbol({
      query: "MyClass",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toContain("**Workspace Symbols**");
    }

    await engine.shutdown();
    rmSync(testDir, { recursive: true, force: true });
  });

  it("returns error when no server configured for extension", async () => {
    const engine = new LspEngine({
      servers: {
        mock: {
          command: "node",
          extensions: [".mock"],
        },
      },
      workingDirectory: "/tmp/test",
    });

    await engine.initialize();

    const result = await engine.hover({
      filePath: "x.unknown",
      line: 1,
      character: 1,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("No LSP server configured");
    }

    await engine.shutdown();
  });

  it("formatting functions are exported and work standalone", () => {
    const diagnostics = [
      {
        severity: 1,
        message: "Error message",
        source: "ts",
        code: 1234,
        startLine: 5,
        startCharacter: 3,
      },
      {
        severity: 2,
        message: "Warning message",
        source: "ts",
        code: 5678,
        startLine: 2,
        startCharacter: 1,
      },
    ];

    const formatted = require("../src/lsp/formatters.js").formatDiagnostics(
      diagnostics,
      "/tmp/test/file.ts",
    );
    expect(formatted).toContain("**Diagnostics**");
    expect(formatted).toContain("**Error** (1)");
    expect(formatted).toContain("_(also has 1 warning)_");
  });
});
