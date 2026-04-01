/**
 * Build script for Claude Code using Bun's bundler API.
 *
 * Handles:
 * - MACRO.* build-time constant injection
 * - bun:bundle feature flag polyfill (all flags default to false)
 * - src/ path alias resolution
 * - Internal Anthropic package stubs
 *
 * Usage: bun run scripts/build.ts
 */

import { type BunPlugin } from "bun";
import { mkdirSync } from "fs";
import { join } from "path";

const PROJECT_ROOT = join(import.meta.dir, "..");
const OUT_DIR = join(PROJECT_ROOT, "dist");

// Ensure output directory exists
mkdirSync(OUT_DIR, { recursive: true });

// Build-time MACRO values
const VERSION = process.env.CLAUDE_CODE_VERSION || "1.0.0-research";
const BUILD_TIME = new Date().toISOString();
const PACKAGE_URL = "@anthropic-ai/claude-code";
const FEEDBACK_CHANNEL = "https://github.com/anthropics/claude-code/issues";
const ISSUES_EXPLAINER =
  "report issues at https://github.com/anthropics/claude-code/issues";
const VERSION_CHANGELOG = "";

// Feature flags — all disabled by default for external builds
const FEATURE_FLAGS: Record<string, boolean> = {
  PROACTIVE: false,
  KAIROS: false,
  BRIDGE_MODE: false,
  DAEMON: false,
  VOICE_MODE: false,
  AGENT_TRIGGERS: false,
  MONITOR_TOOL: false,
  COORDINATOR_MODE: false,
  ABLATION_BASELINE: false,
  DUMP_SYSTEM_PROMPT: false,
  CHICAGO_MCP: false,
};

/**
 * Plugin to handle `bun:bundle` imports.
 * The `feature()` function returns false for all flags in external builds.
 */
const bunBundlePlugin: BunPlugin = {
  name: "bun-bundle-polyfill",
  setup(build) {
    build.onResolve({ filter: /^bun:bundle$/ }, (args) => {
      return {
        path: "bun:bundle",
        namespace: "bun-bundle-polyfill",
      };
    });
    build.onLoad(
      { filter: /.*/, namespace: "bun-bundle-polyfill" },
      (args) => {
        const featureFnBody = Object.entries(FEATURE_FLAGS)
          .map(([k, v]) => `    if (name === ${JSON.stringify(k)}) return ${v};`)
          .join("\n");

        return {
          contents: `
export function feature(name) {
${featureFnBody}
    return false;
}
`,
          loader: "js",
        };
      }
    );
  },
};

/**
 * Plugin to provide inline stubs for internal Anthropic packages.
 * Each package gets properly named exports to satisfy static analysis.
 */
const internalPackageStubPlugin: BunPlugin = {
  name: "internal-package-stubs",
  setup(build) {
    // Map of package names to their required value exports
    const packageExports: Record<string, string[]> = {
      "@ant/claude-for-chrome-mcp": [
        "BROWSER_TOOLS[]",
        "createClaudeForChromeMcpServer",
      ],
      "@ant/computer-use-input": [],
      "@ant/computer-use-mcp": [
        "API_RESIZE_PARAMS{}",
        "DEFAULT_GRANT_FLAGS{}",
        "bindSessionContext",
        "buildComputerUseTools",
        "createComputerUseMcpServer",
        "targetImageSize",
        "getSentinelCategory",
      ],
      "@ant/computer-use-mcp/sentinelApps": ["getSentinelCategory"],
      "@ant/computer-use-mcp/types": [
        "DEFAULT_GRANT_FLAGS{}",
        "getSentinelCategory",
      ],
      "@ant/computer-use-swift": [],
      "@anthropic-ai/claude-agent-sdk": [],
      "@anthropic-ai/mcpb": [],
      "@anthropic-ai/sandbox-runtime": [
        "SandboxManager",
        "SandboxRuntimeConfigSchema",
        "SandboxViolationStore",
      ],
      "@anthropic-ai/foundry-sdk": [],
      "color-diff-napi": ["ColorDiff", "ColorFile", "getSyntaxTheme"],
      "modifiers-napi": ["isModifierPressed"],
    };

    // Match any package in our map (including subpaths like @ant/computer-use-mcp/types)
    build.onResolve(
      { filter: /^(@ant\/|@anthropic-ai\/(sandbox-runtime|claude-agent-sdk|mcpb|foundry-sdk)|color-diff-napi|modifiers-napi)/ },
      (args) => ({
        path: args.path,
        namespace: "internal-stub",
      })
    );

    build.onLoad(
      { filter: /.*/, namespace: "internal-stub" },
      (args) => {
        // Find the best matching exports for this path
        const exports = packageExports[args.path] || [];

        const exportLines = exports
          .map((name) => {
            // Array exports (name[])
            if (name.endsWith("[]")) {
              const cleanName = name.slice(0, -2);
              return `export const ${cleanName} = [];`;
            }
            // Object exports (name{})
            if (name.endsWith("{}")) {
              const cleanName = name.slice(0, -2);
              return `export const ${cleanName} = {};`;
            }
            // ColorDiff/ColorFile need render() method
            if (name === "ColorDiff" || name === "ColorFile") {
              return `export class ${name} { constructor(...a){} render(...a){ return null; } static create(...a){ return new ${name}(); } }`;
            }
            if (
              name === "SandboxManager" ||
              name === "SandboxViolationStore"
            ) {
              return `export class ${name} {
  constructor(...a){}
  static create(...a){ return new ${name}(); }
  static isSupportedPlatform(){ return false; }
  static checkDependencies(...a){ return { satisfied: false, missing: [] }; }
  static wrapWithSandbox(...a){ return a[0]; }
  static initialize(...a){ return Promise.resolve(); }
  static updateConfig(...a){}
  static reset(){ return Promise.resolve(); }
  static getFsReadConfig(){ return {}; }
  static getFsWriteConfig(){ return {}; }
  static getNetworkRestrictionConfig(){ return {}; }
  static getIgnoreViolations(){ return {}; }
  static getAllowUnixSockets(){ return false; }
  static getAllowLocalBinding(){ return false; }
  static getEnableWeakerNestedSandbox(){ return false; }
  static getProxyPort(){ return 0; }
  static getSocksProxyPort(){ return 0; }
  static getLinuxHttpSocketPath(){ return ''; }
  static getLinuxSocksSocketPath(){ return ''; }
  static waitForNetworkInitialization(){ return Promise.resolve(); }
  static getSandboxViolationStore(){ return new ${name === 'SandboxManager' ? 'SandboxViolationStore' : name}(); }
  static annotateStderrWithSandboxFailures(...a){ return a[0]; }
  static cleanupAfterCommand(){ return Promise.resolve(); }
  dispose(){}
}`;
            }
            if (name === "SandboxRuntimeConfigSchema") {
              return `export const ${name} = { parse: (...a) => ({}), safeParse: (...a) => ({ success: true, data: {} }) };`;
            }
            if (
              name.startsWith("create") ||
              name.startsWith("build") ||
              name.startsWith("bind") ||
              name.startsWith("get") ||
              name === "targetImageSize"
            ) {
              return `export function ${name}(...args) { return {}; }`;
            }
            // Default: export as empty object/array
            if (name.endsWith("[]")) {
              const cleanName = name.slice(0, -2);
              return `export const ${cleanName} = [];`;
            }
            return `export const ${name} = {};`;
          })
          .join("\n");

        return {
          contents: `// Stub: ${args.path}\nexport default {};\n${exportLines}\n`,
          loader: "js",
        };
      }
    );
  },
};

console.log("🔨 Building Claude Code...");
console.log(`  Version: ${VERSION}`);
console.log(`  Build time: ${BUILD_TIME}`);
console.log(`  Output: ${OUT_DIR}`);
console.log(`  Feature flags: all disabled (external build)`);
console.log("");

const result = await Bun.build({
  entrypoints: [join(PROJECT_ROOT, "src/entrypoints/cli.tsx")],
  outdir: OUT_DIR,
  target: "bun",
  format: "esm",
  splitting: false,
  sourcemap: "external",
  minify: false,
  plugins: [bunBundlePlugin, internalPackageStubPlugin],
  define: {
    "MACRO.VERSION": JSON.stringify(VERSION),
    "MACRO.BUILD_TIME": JSON.stringify(BUILD_TIME),
    "MACRO.PACKAGE_URL": JSON.stringify(PACKAGE_URL),
    "MACRO.NATIVE_PACKAGE_URL": "undefined",
    "MACRO.FEEDBACK_CHANNEL": JSON.stringify(FEEDBACK_CHANNEL),
    "MACRO.ISSUES_EXPLAINER": JSON.stringify(ISSUES_EXPLAINER),
    "MACRO.VERSION_CHANGELOG": JSON.stringify(VERSION_CHANGELOG),
  },
  external: [
    // Node.js built-ins
    "node:*",
    "fs",
    "fs/promises",
    "path",
    "crypto",
    "os",
    "util",
    "url",
    "http",
    "https",
    "net",
    "tls",
    "dns",
    "stream",
    "events",
    "buffer",
    "child_process",
    "process",
    "readline",
    "tty",
    "v8",
    "zlib",
    "async_hooks",
    "perf_hooks",
    // Keep all npm deps external (not bundled)
    "@alcalzone/ansi-tokenize",
    "@anthropic-ai/sdk",
    "@aws-sdk/client-bedrock-runtime",
    "@commander-js/extra-typings",
    "@growthbook/growthbook",
    "@modelcontextprotocol/sdk",
    "@opentelemetry/*",
    "ajv",
    "asciichart",
    "auto-bind",
    "axios",
    "bidi-js",
    "chalk",
    "chokidar",
    "cli-boxes",
    "code-excerpt",
    "diff",
    "emoji-regex",
    "env-paths",
    "execa",
    "figures",
    "fuse.js",
    "get-east-asian-width",
    "google-auth-library",
    "highlight.js",
    "https-proxy-agent",
    "ignore",
    "indent-string",
    "jsonc-parser",
    "lodash-es",
    "lru-cache",
    "marked",
    "p-map",
    "picomatch",
    "proper-lockfile",
    "qrcode",
    "react",
    "react-reconciler",
    "semver",
    "shell-quote",
    "signal-exit",
    "stack-utils",
    "strip-ansi",
    "supports-hyperlinks",
    "tree-kill",
    "type-fest",
    "undici",
    "usehooks-ts",
    "vscode-jsonrpc",
    "vscode-languageserver-protocol",
    "vscode-languageserver-types",
    "wrap-ansi",
    "ws",
    "xss",
    "zod",
    "@anthropic-ai/bedrock-sdk",
    "@anthropic-ai/vertex-sdk",
    "@anthropic-ai/foundry-sdk",
    "@azure/identity",
    "@aws-sdk/client-bedrock",
    "@aws-sdk/client-sts",
    "fflate",
    "yaml",
    "sharp",
    "modifiers-napi",
    "turndown",
  ],
});

if (!result.success) {
  console.error("❌ Build failed!");
  for (const log of result.logs) {
    console.error(`  ${log.message}`);
  }
  process.exit(1);
} else {
  console.log(`✅ Build succeeded!`);
  console.log(`  Output files:`);
  for (const output of result.outputs) {
    const sizeKB = (output.size / 1024).toFixed(1);
    console.log(`    ${output.path} (${sizeKB} KB)`);
  }
}
