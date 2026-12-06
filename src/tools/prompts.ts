/**
 * @fileoverview System instruction descriptions for standard agent tools.
 * @packageDocumentation
 */

/**
 * System prompt description for ReadFileTool.
 */
export const readFileDescription =
  "Reads content from a file in the workspace with 1-based line numbering. " +
  "Supports start line offset and line limit parameters for efficiently inspecting large files. " +
  "Binary files and blocking device files are automatically rejected.";

/**
 * System prompt description for WriteFileTool.
 */
export const writeFileDescription =
  "Writes the complete content to a file in the workspace. " +
  "If the file does not exist, it is created along with any necessary parent directories. " +
  "If the file already exists, it is completely overwritten.";

/**
 * System prompt description for EditFileTool.
 */
export const editFileDescription =
  "Performs surgical string replacement in a workspace file. " +
  "Requires exact matching of 'oldString' with existing file content, including indentation. " +
  "If 'oldString' appears multiple times, specify 'replaceAll: true' or provide unique surrounding context.";

/**
 * System prompt description for BashTool.
 */
export const bashDescription =
  "Executes a shell command in the workspace directory with the host permissions of the current process user. " +
  "Environment variables are sanitized, but the shell is not an isolated sandbox. " +
  "Captures combined output and exit codes. Supports waitMsBeforeAsync to wait in foreground before detaching as a background task, " +
  "and optional timeoutMs for hard process lifetime.";

/**
 * System prompt description for TaskManagerTool.
 */
export const taskManagerDescription =
  "Manages background shell tasks created by bash commands. " +
  "Supports listing active and recent tasks, line-paged log inspection with offset and limit, " +
  "delivering interactive stdin input, terminating running processes, and deleting completed tasks.";

/**
 * System prompt description for GlobTool.
 */
export const globDescription =
  "Searches for files across the workspace matching a glob pattern (e.g. '**/*.ts', 'src/**/*.json'). " +
  "Supports directoryPath scoping and automatically ignores version control and dependency directories like .git and node_modules. " +
  "Returns matching relative file paths with a cap of 250 results.";

/**
 * System prompt description for GrepTool.
 */
export const grepDescription =
  "Searches file contents across the workspace matching a regular expression pattern. " +
  "Supports single-file targeting via filePath or directory scoping via directoryPath with optional file glob filtering, " +
  "and case-insensitive matching. Returns matching relative file paths with line numbers and line content.";

/**
 * System prompt description for WebFetchTool.
 */
export const webFetchDescription =
  "Fetches web page content from a specified HTTP or HTTPS URL and converts it into clean Markdown. " +
  "Accepts an optional 'prompt' parameter to run a focused extraction using the active model, returning " +
  "only the targeted information instead of the full page. " +
  "Includes SSRF protection (blocks private, loopback, and local network addresses), cross-host redirect detection, " +
  "and a 15-minute in-memory response cache.";

/**
 * System prompt description for WebSearchTool.
 */
export const webSearchDescription =
  "Searches the web using DuckDuckGo with automatic redirect unwrapping, HTML-to-Markdown conversion via Turndown, " +
  "pagination, time filtering ('day', 'week', 'month', 'year'), SafeSearch moderation, region targeting, domain filtering, " +
  "and instant answer retrieval. Results are cached in memory for 15 minutes.";

/**
 * System prompt description for LspTool.
 */
export const lspDescription =
  "Queries a Language Server Protocol (LSP) server for semantic code intelligence about a file. " +
  "Uses a persistent in-memory process pool with lazy initialization and automatic idle shutdown.\n\n" +
  "Available operations:\n" +
  "  hover             — Type signature and documentation at a cursor position.\n" +
  "  goToDefinition    — Source location(s) where a symbol is defined.\n" +
  "  goToImplementation— Concrete implementation(s) of an interface or abstract member.\n" +
  "  findReferences    — All sites that reference a symbol across the workspace.\n" +
  "  documentSymbol    — Full symbol outline tree of a file (classes, functions, variables).\n" +
  "  workspaceSymbol   — Search for symbols by name across the entire workspace.\n" +
  "  diagnostics       — Compiler errors, warnings, and hints reported by the language server.\n\n" +
  "Coordinate rules:\n" +
  "- 'line' and 'character' are 1-based (line 1, character 1 is the start of the file).\n" +
  "- Required for: 'hover', 'goToDefinition', 'goToImplementation', 'findReferences'.\n" +
  "- Optional and omitted for: 'diagnostics', 'documentSymbol', 'workspaceSymbol'.";

/**
 * System prompt description for InfoTool.
 */
export const infoDescription =
  "Reports minimal, read-only environment facts for the agent: git working-tree " +
  "status (clean / modified / untracked / notGitRepo), local date and time in the " +
  "user's locale and timezone, operating system platform and architecture " +
  "(e.g. linux x64, darwin arm64, win32 x64), and the interactive shell " +
  "(basename of $SHELL). No arguments required.";
