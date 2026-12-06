/**
 * @fileoverview Built-in tool for reporting minimal, high-signal environment
 * information to the agent: git working-tree status, local date/time, OS
 * platform, and interactive shell. Read-only — no writes, no process spawning
 * beyond a single `git status --porcelain` probe.
 * @packageDocumentation
 */

import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import { z } from "zod";
import type { AgentTool } from "./AgentTool.js";
import type { ToolExecutionContext } from "./ToolExecutionContext.js";
import { infoDescription } from "./prompts.js";

/**
 * Input parameter schema for InfoTool. No required fields — the tool always
 * returns the same four read-only facts.
 */
export const infoInputSchema = z.object({});

/**
 * Result structure produced by InfoTool.
 */
export interface InfoOutput {
  /** Git working-tree status: clean / modified / untracked / notGitRepo. */
  readonly gitStatus: "clean" | "modified" | "untracked" | "notGitRepo";
  /** Local date and time formatted in the user's locale and timezone. */
  readonly localDateTime: string;
  /** Operating system platform and architecture: linux x64 / darwin arm64 / win32 x64 / etc. */
  readonly platform: string;
  /** Name of the interactive shell (basename of $SHELL), or "unknown". */
  readonly shell: string;
}

/**
 * Probes the git working-tree status inside `workingDirectory`.
 *
 * Runs `git status --porcelain` once. Returns:
 * - `"notGitRepo"` when the directory is not a git repository or git is unavailable.
 * - `"clean"` when the porcelain output is empty.
 * - `"untracked"` when every changed line is an untracked entry (`?? ` prefix).
 * - `"modified"` otherwise (staged or working-tree modifications present).
 */
function probeGitStatus(workingDirectory: string): InfoOutput["gitStatus"] {
  let output: string;
  try {
    output = execFileSync("git", ["status", "--porcelain"], {
      cwd: workingDirectory,
      encoding: "utf-8",
      maxBuffer: 1024 * 1024,
    }).trim();
  } catch {
    return "notGitRepo";
  }

  if (output.length === 0) {
    return "clean";
  }

  const lines = output.split("\n").filter(Boolean);
  const allUntracked = lines.every((line) => line.startsWith("?? "));

  return allUntracked ? "untracked" : "modified";
}

/**
 * Resolves the interactive shell name from the process environment.
 */
function resolveShell(): string {
  const shellEnv = process.env.SHELL ?? process.env.ComSpec;
  if (!shellEnv) {
    return "unknown";
  }
  return basename(shellEnv);
}

/**
 * Built-in tool for reporting minimal environment information.
 */
export class InfoTool implements AgentTool<typeof infoInputSchema, InfoOutput> {
  public static readonly toolName = "info";

  public readonly name = InfoTool.toolName;
  public readonly description = infoDescription;
  public readonly inputSchema = infoInputSchema;

  /**
   * Reports read-only environment facts: git status, local date/time,
   * platform, and shell.
   *
   * @param parameters - No required fields.
   * @param context - The execution context (workingDirectory used for git probe).
   * @returns A promise resolving to the structured info output.
   */
  public async execute(
    _parameters: z.infer<typeof infoInputSchema>,
    context: ToolExecutionContext,
  ): Promise<InfoOutput> {
    return {
      gitStatus: probeGitStatus(context.workingDirectory),
      localDateTime: new Date().toLocaleString(),
      platform: `${process.platform} ${process.arch}`,
      shell: resolveShell(),
    };
  }
}
