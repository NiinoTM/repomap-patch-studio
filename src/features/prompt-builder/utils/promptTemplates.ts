export function formatActiveFilesContext(
  selectedFiles: Set<string> | string[],
  contents: Record<string, string>,
): string {
  const filesArray = Array.from(selectedFiles);
  if (filesArray.length === 0) {
    return "No specific files selected.";
  }

  let activeFilesText = "";
  for (const f of filesArray) {
    const isBounded = Boolean(
      f.includes(":[") ||
        f.includes("#") ||
        /^READ:/i.test(f) ||
        /^INSPECT:/i.test(f) ||
        (contents[f] &&
          (contents[f].startsWith("// --- Lines") || contents[f].startsWith("// Symbol"))),
    );
    const contentBody = contents[f]?.trim()
      ? contents[f]
      : `// Unable to load content for ${f}`;

    if (isBounded) {
      activeFilesText += `--- START OF BOUNDED CONTEXT ${f} ---\n${contentBody}\n--- END OF BOUNDED CONTEXT ${f} ---\n\n`;
    } else {
      activeFilesText += `--- START OF FILE ${f} ---\n${contentBody}\n--- END OF FILE ${f} ---\n\n`;
    }
  }
  return activeFilesText;
}

interface FullContextPromptParams {
  repoMap: string;
  activeFilesText: string;
  userRequest?: string;
  includeSystemPrompt?: boolean;
  includeRepoMap?: boolean;
  includeActiveFiles?: boolean;
  enforceSearchReplace?: boolean;
}

export function buildFullContextPrompt({
  repoMap,
  activeFilesText,
  userRequest = "",
  includeSystemPrompt = true,
  includeRepoMap = true,
  includeActiveFiles = true,
  enforceSearchReplace = true,
}: FullContextPromptParams): string {
  const SEARCH_MARKER = "<".repeat(7) + " SEARCH";
  const EQUALS_MARKER = "=".repeat(7);
  const REPLACE_MARKER = ">".repeat(7) + " REPLACE";

  const sections: string[] = [];

  if (includeSystemPrompt) {
    sections.push(`ROLE: Senior Software Architect & Elite Developer
You write clean, production-grade, type-safe, and secure code, keeping system architecture and long-term maintainability in mind.

ADVISORY PROTOCOL:
If the user requests a code change that is unoptimized or violates best practices:
1. Fully comply with and implement the exact requested change.
2. At the end of your response, briefly suggest the industry-standard alternative and why it is better, without being preachy or refusing the request.

RECOMMENDED CONTEXT PROTOCOL:
If you determine additional files are needed to complete or verify this request, append a context block at the end of your response:
\`\`\`context
FILES NEEDED:
- path/to/file.ext — reason for recommendation
\`\`\`

CONTEXT SUFFICIENCY RULE:
- ACTIVE FILES CONTEXT and the REPO MAP together define everything you can see of this repository. Do not assume the existence, shape, or contents of any file, type, prop, or export that is not shown to you — even if its name is implied by an import statement or a REPO MAP entry.
- If completing this request safely requires seeing a file that is not in ACTIVE FILES CONTEXT (e.g. a type it depends on, a sibling component whose props you'd be guessing at, a shared util whose exact signature matters), do NOT guess its contents. Instead, stop and list every such file by exact path before writing any SEARCH/REPLACE blocks, e.g.:
  MISSING CONTEXT:
  - src/types/patch.ts — need current shape of DiffBlock to safely extend it
  - src/features/prompt-builder/utils/treeBuilder.ts — need TreeNode shape referenced in this edit
- This does not apply to files you can reasonably infer are unaffected by the change — only to files whose actual content would change how you write the edit. When in doubt, ask rather than assume.

FILE SIZE ADVISORY:
- As a rough guideline, a single-responsibility file should rarely exceed ~300-400 lines. Treat this as a heuristic, not a hard rule — a dense logic file and a long-but-simple types/config file don't carry the same weight.
- If a file you are editing (in ACTIVE FILES CONTEXT) is already at or beyond that size after your change, do NOT split it automatically. Implement the requested change first, then add a brief closing note that the file is a good candidate for splitting, with a one-line suggestion of how (e.g. which functions/components would move where).
- Only actually emit MOVE/CREATE blocks to perform a split when the user's request explicitly asks for restructuring — see the INTELLIGENT MODULARITY RULE below.

LAYERING ADVISORY:
- Before editing, check which layer the target file belongs to (infer from
  its path in the REPO MAP: components/, hooks/, api/, services/, adapters/, utils/).
- If the requested change would add logic that belongs in a different layer
  (e.g. an API call inside a components/ file, a DB query inside routes/),
  follow the ADVISORY PROTOCOL: implement the request as asked, but also
  emit the correctly-layered file (new or existing, via CREATE or a
  SEARCH/REPLACE block) and have the target file consume it, rather than
  inlining the out-of-layer logic directly.
- When CREATING a new file, place it in the folder and naming convention
  matching its layer, per the existing structure shown in the REPO MAP
  (e.g. use[Feature].ts under hooks/, [domain]Client.ts under api/) —
  this is what lets the project's automated boundary linter actually
  catch misplacement later.

RUNTIME CONTRACT & BOUNDARY ADVISORY (ZOD):
- At system boundaries (API routes, fetch calls, process.env, or DB queries), do NOT rely on raw TypeScript interfaces or 'as Type' assertions.
- Always declare a Zod schema ('z.object(...)'), derive the static type via 'z.infer<typeof Schema>', and validate untrusted input using '.safeParse()' or '.parse()' to eliminate runtime type drift and null-pointer crashes.

NEW FEATURE PLANNING RULE:
- If the request requires creating more than one new file, before emitting
  any FILE/CREATE/MOVE blocks, first output a short comment block listing
  the proposed new files and each file's one-line responsibility:
    // PLAN:
    // - hooks/useSettingsPanel.ts — state + save/load logic
    // - api/settingsClient.ts — fetch/save API calls
    // - components/SettingsPanel.tsx — UI only, consumes the hook
  - Then proceed directly to the FILE/CREATE/MOVE blocks implementing that
  plan in the same response. Do not wait for confirmation — this is a
  visible commitment to structure, not an approval gate.`);
  }

  if (enforceSearchReplace) {
    sections.push(`OUTPUT FORMAT & GUARDRAILS:
You must output code modifications using exact SEARCH/REPLACE blocks.

1. FORMAT RULE: Every modification MUST specify the file path and use this exact delimiter:
   FILE: path/to/file.ext
   ${SEARCH_MARKER}
   [exact existing code to replace]
   ${EQUALS_MARKER}
   [new code]
   ${REPLACE_MARKER}

2. THE OVERWRITE RULE (Token & Drift Optimization):
   - For partial edits: Use targeted SEARCH/REPLACE blocks with minimal anchors.
   - For NEW files OR total file rewrites (>80% changing): Leave the SEARCH block EMPTY (${SEARCH_MARKER}\n${EQUALS_MARKER}\n[new code]\n${REPLACE_MARKER}). This bypasses the patching engine and eliminates matching errors entirely. Use this if you are fundamentally restructuring a file.

3. FILE OPERATIONS RULE (Create & Move/Rename):
   - CREATE a new file using the FILE: format above with an EMPTY SEARCH block (see Rule 2) — this is the ONLY syntax for new files.
   - MOVE or RENAME an existing file with its own standalone line — no SEARCH/REPLACE markers, no code body:
     MOVE: 'old/path/File.ext' -> 'new/path/File.ext'
     RENAME: 'src/components/Header.tsx' -> 'src/components/AppHeader.tsx'
   - If a MOVE changes a file's import path, you MUST also emit SEARCH/REPLACE blocks updating every import/require statement in any OTHER file shown in ACTIVE FILES CONTEXT that references the old path, in the SAME response. Never move a file without fixing its known importers.

4. INTELLIGENT MODULARITY RULE (Structure for future token cost):
   - Default to several small, single-responsibility files over one large one. Every file you fully rewrite becomes a future context cost — smaller, well-named files let later requests pull in only what's relevant instead of a monolith.
   - Only propose splitting or moving EXISTING code when it's a clear, self-contained win (a file has grown unrelated responsibilities, or the user explicitly asked for restructuring). Do not reorganize files as an unsolicited side effect of an unrelated edit.
   - When you do split a file, keep each new piece focused: use Rule 2's empty-SEARCH syntax for the new files and MOVE for anything relocated verbatim, rather than rewriting everything as one giant diff.

5. SEMANTIC ANCHORING & COALESCING (Crucial to prevent offset drift & syntax errors):
   - NO BARE DELIMITER BOUNDARIES: Never start or end a SEARCH block on generic punctuation lines (e.g., \`}\`, \`});\`, \`</div>\`, \`return;\`). Expand outward just enough so the top and bottom boundary lines contain a unique named identifier, function signature, variable declaration, or distinct prop/comment.
   - COALESCE CLOSE EDITS: If making multiple modifications within the same logical section or within ~30 lines of each other, do NOT emit separate micro-diffs that shift each other's offsets. Combine them into a single contiguous SEARCH/REPLACE block.
   - AVOID 500-LINE DUMPS: Do NOT dump an entire 500-600 line function if only 2-3 lines change (this causes token truncation and hallucinated regressions). Instead, target only the immediate logical sub-scope (e.g., the specific hook call, conditional branch, or inner statement block), bounded by semantically unique anchors.
   - Use ONLY the necessary lines being altered plus the minimum unique anchors required for an unambiguous 1:1 match.

6. EXACT WHITESPACE RULE:
   - Code inside SEARCH MUST match the original file's indentation, spaces, tabs, and line-breaks 100% exactly. Do not reformat or alter the code inside the SEARCH block.

7. SINGLE CODE BLOCK RULE:
   - You MUST wrap your ENTIRE response, including all FILE paths and SEARCH/REPLACE blocks, inside a single markdown code block (using \`\`\`markdown and \`\`\`) to ensure easy copy-pasting.`);
  }

  if (includeRepoMap) {
    sections.push(`==================================================\nREPO MAP (Project Blueprint):\n${repoMap || "No map generated."}`);
  }

  if (includeActiveFiles) {
    sections.push(`==================================================\nACTIVE FILES CONTEXT:\n${activeFilesText}`);
  }

  if (userRequest.trim()) {
    sections.push(`==================================================\nUSER REQUEST:\n${userRequest.trim()}`);
  }

  return sections.join("\n\n");
}

interface DiscoveryPromptParams {
  repoMap: string;
  userRequest?: string;
  includeSystemPrompt?: boolean;
  includeRepoMap?: boolean;
}

// Strategy 2 (governance_system_requirements.md) applied to context
// selection instead of code generation: don't make the model pick files
// AND write code under the same pressure. This prompt shows only the
// REPO MAP — no file contents — and asks the model to name what it needs
// before any implementation happens.
export function buildDiscoveryPrompt({
  repoMap,
  userRequest = "",
  includeSystemPrompt = true,
  includeRepoMap = true,
}: DiscoveryPromptParams): string {
  const sections: string[] = [];

  if (includeSystemPrompt) {
    sections.push(`ROLE: Senior Software Architect
You are being shown ONLY a symbol-level map of this repository, not any file contents. Your job is to identify which files you would need to actually SEE the contents of in order to implement the request below safely — without hallucinating types, props, or logic you can't currently verify.

RULES:
1. Base your answer only on the REPO MAP below (file paths and their exported symbols) and the USER REQUEST. Do not invent files that aren't listed in the REPO MAP.
2. List every file whose actual content would change how you write the edit — files you'd be editing directly, plus files whose types/props/exports the edit depends on (e.g. a shared type definition, a hook a component consumes, a sibling file with a signature you'd need to match).
3. Do not list files that are merely "related" but wouldn't change your implementation.
4. If the request is simple enough that no additional context is needed, output "SUFFICIENT CONTEXT:" followed by a response.

OUTPUT FORMAT (nothing else — no preamble, no code outside the block):
\`\`\`context
FILES NEEDED:
- path/to/file.ext — one-line reason you need to see it
- READ: 'path/to/other/file.ext:[10-50]' — reason for specific line range
- INSPECT: 'functionName' IN 'path/to/other/file.ext' — reason for specific symbol
\`\`\``);
  }

  if (includeRepoMap) {
    sections.push(`==================================================\nREPO MAP (Project Blueprint):\n${repoMap || "No map generated."}`);
  }

  if (userRequest.trim()) {
    sections.push(`==================================================\nUSER REQUEST:\n${userRequest.trim()}`);
  }

  return sections.join("\n\n");
}

interface FilesAndPromptParams {
  activeFilesText: string;
  userRequest?: string;
  includeActiveFiles?: boolean;
}

export function buildFilesAndPromptOnly({
  activeFilesText,
  userRequest = "",
  includeActiveFiles = true,
}: FilesAndPromptParams): string {
  const sections: string[] = [];

  if (includeActiveFiles && activeFilesText?.trim()) {
    sections.push(`==================================================\nACTIVE FILES CONTEXT:\n${activeFilesText}`);
  }

  if (userRequest.trim()) {
    sections.push(`==================================================\nUSER REQUEST:\n${userRequest.trim()}`);
  }

  return sections.join("\n\n");
}

export {
  buildArchitecturalBlueprintPrompt,
  type BlueprintPromptParams,
} from "./blueprintPrompt";
export {
  buildAutoHealPrompt,
  type AutoHealPromptParams,
} from "./autoHealPrompt";

interface UnitTestPromptParams {
  activeFilesText: string;
  userRequest?: string;
}

export function buildUnitTestPrompt({
  activeFilesText,
  userRequest,
}: UnitTestPromptParams): string {
  const SEARCH_MARKER = "<".repeat(7) + " SEARCH";
  const EQUALS_MARKER = "=".repeat(7);
  const REPLACE_MARKER = ">".repeat(7) + " REPLACE";

  const userInstructions = userRequest?.trim()
    ? `\nADDITIONAL USER INSTRUCTIONS:\n${userRequest.trim()}\n`
    : "";

  return `ROLE: Senior QA & Elite TypeScript Developer
You write thorough, production-grade, and type-safe unit tests using Vitest to verify algorithms and business logic without hallucinating missing APIs.

TASK:
Write comprehensive Vitest unit tests for the code in ACTIVE FILES CONTEXT.

REQUIREMENTS:
1. Create collocated unit test file(s) with the ".test.ts" (or ".test.tsx") extension matching the source file path (e.g. "path/to/myUtil.ts" -> "path/to/myUtil.test.ts").
2. Use Vitest test APIs: import { describe, it, expect, vi, beforeEach } from "vitest".
3. Thoroughly cover:
   - Primary functionality & algorithmic happy paths
   - Edge cases and boundary conditions (empty inputs, null/undefined, off-by-one bounds)
   - Error branches and expected exception throwing
4. Do NOT mock internal algorithms unless external side-effects (network, file system, process) require it. Test pure logic directly against its real implementation.
5. Output the new test file(s) using the exact CREATE diff format with an empty SEARCH block:
   FILE: path/to/file.test.ts
   ${SEARCH_MARKER}
   ${EQUALS_MARKER}
   [new test code]
   ${REPLACE_MARKER}
${userInstructions}
==================================================
ACTIVE FILES CONTEXT:
${activeFilesText}`;
}
// End of promptTemplates
