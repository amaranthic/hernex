/**
 * @fileoverview Configuration contracts for instantiating and running the AgentEngine.
 * @packageDocumentation
 */

import type { HernexModelInput } from "../model/types.js";
import type { ProviderRegistry } from "../model/ProviderRegistry.js";
import type { AgentHooks } from "../hooks/index.js";
import type { AgentReasoningLevel, ThreadStore } from "../threads/index.js";
import type { CheckpointStore } from "../checkpoints/index.js";
import type { TaskManager } from "../tools/index.js";
import type { ToolRegistry } from "../tools/index.js";

/**
 * Default maximum number of initial request / transport retries for language model calls.
 */
export const defaultMaxRetries = 10;

/**
 * Hard upper limit cap for maxRetries to prevent unbounded retry loops.
 */
export const maxAllowedMaxRetries = 15;

/**
 * Default maximum number of mid-stream provider error retries during streaming.
 */
export const defaultStreamRetries = 10;

/**
 * Hard upper limit cap for streamRetries to prevent unbounded retry loops.
 */
export const maxAllowedStreamRetries = 15;

/**
 * Resolves and clamps the effective retry count between 0 and maximum cap (15).
 *
 * @param requested - The explicitly requested retry count, if any.
 * @param fallback - The fallback retry count if not requested.
 * @param maxCap - The hard maximum upper bound cap (default: 15).
 * @returns Clamped non-negative integer retry count.
 *
 * @example
 * ```typescript
 * const retries = resolveRetryCount(20, defaultMaxRetries, maxAllowedMaxRetries); // 15
 * ```
 */
export function resolveRetryCount(
  requested: number | undefined,
  fallback: number,
  maxCap: number = maxAllowedMaxRetries,
): number {
  const value = requested ?? fallback;
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(Math.floor(value), maxCap);
}

/**
 * Static configuration options for instantiating an AgentEngine.
 */
export interface AgentEngineConfig {
  /**
   * Unique identifier of the conversational thread.
   */
  readonly threadId: string;

  /**
   * Root working directory for tool operations and relative path resolution.
   */
  readonly workingDirectory: string;

  /**
   * Model specification formatted as "provider/model_id" or a pre-instantiated LanguageModel.
   */
  readonly model: HernexModelInput;

  /**
   * Mandatory API key used for resolving provider credentials.
   */
  readonly apiKey: string;

  /**
   * Mandatory base URL for the model provider endpoint.
   */
  readonly baseUrl: string;

  /**
   * Tool registry supplying available agent tools and schema definitions.
   */
  readonly tools: ToolRegistry;

  /**
   * Optional custom provider registry for isolated resolution.
   */
  readonly providerRegistry?: ProviderRegistry | undefined;

  /**
   * Optional system instructions passed to the model across all turns.
   */
  readonly instructions?: string | undefined;

  /**
   * Optional TaskManager instance for background shell process management.
   */
  readonly taskManager?: TaskManager | undefined;

  /**
   * Optional consumer lifecycle and authorization hooks.
   */
  readonly hooks?: AgentHooks | undefined;

  /**
   * Optional root directory path for persistent thread and checkpoint storage.
   * If provided, Hernex internally creates FileThreadStore and FileCheckpointStore
   * under this single root. Threads and checkpoints share the same folder.
   * If null/undefined, engine runs in-memory only (no disk persistence).
   * Requires `home` when `persist: true` or `checkpoint: true`.
   */
  readonly home?: string | undefined;

  /**
   * Optional top-level reasoning/thinking effort level for the model.
   * Controls how much reasoning the model performs before generating a response.
   */
  readonly reasoning?: AgentReasoningLevel | undefined;

  /**
   * Maximum autonomous tool-execution steps allowed within a single turn before stopping.
   * Defaults to 25.
   */
  readonly maxSteps?: number | undefined;

  /**
   * Maximum number of initial request/transport retries for failed model calls.
   * Automatically clamped to `maxAllowedMaxRetries` (15). Defaults to `defaultMaxRetries` (10).
   */
  readonly maxRetries?: number | undefined;

  /**
   * Maximum number of mid-stream provider error retries during streaming generation.
   * Automatically clamped to `maxAllowedStreamRetries` (15). Defaults to `defaultStreamRetries` (10).
   */
  readonly streamRetries?: number | undefined;

  /**
   * Whether to persist the conversation thread, metadata, and transcript to disk.
   * Defaults to false (completely in-memory and ephemeral).
   */
  readonly persist?: boolean | undefined;

  /**
   * Whether to enable content-addressed file delta checkpoints.
   * Invariant: Requires `persist: true`. If `persist` is false, checkpointing is strictly disabled.
   * Defaults to false.
   */
  readonly checkpoint?: boolean | undefined;

  /**
   * Optional global abort signal for cancelling in-flight engine operations.
   */
  readonly abortSignal?: AbortSignal | undefined;

  /**
   * Optional custom persistent ThreadStore backing this engine instance.
   * If omitted and `persist: true`, a FileThreadStore is instantiated automatically.
   */
  readonly threadStore?: ThreadStore | undefined;

  /**
   * Optional custom CheckpointStore backing this engine instance.
   * If omitted and `persist: true` & `checkpoint: true`, a FileCheckpointStore is instantiated automatically.
   */
  readonly checkpointStore?: CheckpointStore | undefined;
}

/**
 * Options provided when executing a single autonomous turn via runTurn.
 */
export interface RunTurnOptions {
  /**
   * The user message or prompt initiating the turn.
   */
  readonly userPrompt: string;

  /**
   * One-based sequence index for the active turn within the thread.
   * Defaults to 1 if not specified.
   */
  readonly turnIndex?: number;

  /**
   * Optional per-turn instructions appended to or overriding base instructions.
   */
  readonly instructions?: string;

  /**
   * Optional per-turn reasoning effort level overriding the engine-level setting.
   */
  readonly reasoning?: AgentReasoningLevel;

  /**
   * Optional per-turn model override formatted as "provider/model_id" or a LanguageModel.
   */
  readonly model?: HernexModelInput;

  /**
   * Optional API key override for the per-turn model.
   */
  readonly apiKey?: string;

  /**
   * Optional base URL override for the per-turn model endpoint.
   */
  readonly baseUrl?: string;

  /**
   * Maximum autonomous steps for this specific turn.
   */
  readonly maxSteps?: number;

  /**
   * Optional per-turn override for maximum request/transport retries.
   * Automatically clamped to `maxAllowedMaxRetries` (15).
   */
  readonly maxRetries?: number;

  /**
   * Optional per-turn override for mid-stream provider error retries.
   * Automatically clamped to `maxAllowedStreamRetries` (15).
   */
  readonly streamRetries?: number;

  /**
   * Optional abort signal for cancelling this specific turn.
   */
  readonly abortSignal?: AbortSignal;

  /**
   * Optional product-defined metadata passed through to turn hooks.
   */
  readonly metadataOverride?: Readonly<Record<string, unknown>>;
}
