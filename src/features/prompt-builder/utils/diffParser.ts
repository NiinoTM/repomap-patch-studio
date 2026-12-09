import { DiffBlock } from "../../../types/patch";

interface IdleParseResult {
  nextFile: string;
  nextState?: "SEARCH";
  moveBlock?: DiffBlock;
  deleteBlock?: DiffBlock;
}

function parseIdleLine(trimmed: string, currentFile: string): IdleParseResult {
  const explicitMatch = trimmed.match(
    /^(?:FILE|OVERWRITE FILE|File|Path)\s*:?\s*(?:[`"']([^`"'\n]+)[`"']|([^\s`"':*]+))(?:\s*(?:—|--|-|:)\s*.*)?$/i,
  );
  const mdMatch = !explicitMatch
    ? trimmed.match(
        /^(?:###|\*\*)\s*:?\s*(?:[`"']([^`"'\n]+)[`"']|([^\s`"':*]+))(?:\s*(?:—|--|-|:)\s*.*)?$/i,
      )
    : null;
  const mdCandidate = mdMatch ? (mdMatch[1] || mdMatch[2] || "").trim().replace(/\*\*$/, "") : "";
  const rawFile = explicitMatch
    ? (explicitMatch[1] || explicitMatch[2] || "").trim().replace(/\*\*$/, "")
    : /[./\\]/.test(mdCandidate)
      ? mdCandidate
      : "";
  const nextFile = rawFile || currentFile;

  const moveMatch = trimmed.match(
    /^(MOVE|RENAME|Move|Rename)\s*:?\s*[`"']?([^`"'\n]+?)[`"']?\s*(?:->|→|to)\s*[`"']?([^`"'\n]+?)[`"']?$/i,
  );

  let moveBlock: DiffBlock | undefined;
  if (moveMatch) {
    const isRename = /^rename$/i.test(moveMatch[1]);
    moveBlock = {
      id: "",
      file: moveMatch[2].trim(),
      status: "match",
      search: "",
      replace: "",
      type: "move",
      changeType: isRename ? "RENAME" : "MOVE",
      moveTo: moveMatch[3].trim(),
    };
  }

  const deleteMatch = trimmed.match(
    /^(DELETE|RM|Delete|Rm)\s*:?\s*[`"']?([^`"'\n]+?)[`"']?$/i,
  );

  let deleteBlock: DiffBlock | undefined;
  if (deleteMatch) {
    deleteBlock = {
      id: "",
      file: deleteMatch[2].trim(),
      status: "match",
      search: "",
      replace: "",
      type: "delete",
      changeType: "DELETE",
    };
  }

  const isSearchStart = trimmed === "<<<<<<< SEARCH";
  return {
    nextFile,
    nextState: isSearchStart ? "SEARCH" : undefined,
    moveBlock,
    deleteBlock,
  };
}

function parseCreateOverwrites(
  rawText: string,
  blocks: DiffBlock[],
  startIndex: number,
): void {
  const createRegex =
    /(?:Create|Overwriting|File:)[ \t]*[`'"]?([^`'":\n\s]+|[`'"][^`'":\n]+[`'"])[`'"]?:?[ \t]*\n```[a-zA-Z]*\n([\s\S]*?)\n```/gi;
  let match;
  let index = startIndex;

  while ((match = createRegex.exec(rawText)) !== null) {
    const filePath = match[1].replace(/[`'"]/g, "").trim();
    const replaceContent = match[2];
    const isDuplicate = blocks.some(
      (b) => b.file === filePath && b.replace === replaceContent,
    );
    if (!isDuplicate) {
      console.log(`[Parser] 📝 Found Create/Overwrite block for ${filePath}`);
      blocks.push({
        id: String(index++),
        file: filePath,
        status: "match",
        search: "",
        replace: replaceContent,
        changeType: "CREATE",
      });
    }
  }
}

export function parseDiffBlocks(rawText: string): DiffBlock[] {
  console.log("[Parser] Starting parse. Input length:", rawText?.length);
  if (!rawText || !rawText.trim()) return [];

  const lines = rawText.split(/\r\n|\n|\r/);
  const blocks: DiffBlock[] = [];
  let index = 1;

  let state: "IDLE" | "SEARCH" | "REPLACE" = "IDLE";
  let currentSearch: string[] = [];
  let currentReplace: string[] = [];
  let currentFile = "Active File";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (state === "IDLE") {
      const { nextFile, nextState, moveBlock, deleteBlock } = parseIdleLine(
        trimmed,
        currentFile,
      );
      currentFile = nextFile;
      if (moveBlock) {
        moveBlock.id = String(index++);
        blocks.push(moveBlock);
      }
      if (deleteBlock) {
        deleteBlock.id = String(index++);
        blocks.push(deleteBlock);
      }
      if (nextState) {
        state = nextState;
        currentSearch = [];
        currentReplace = [];
      }
    } else if (state === "SEARCH") {
      if (trimmed === "=======") {
        state = "REPLACE";
      } else {
        const headerCandidate = parseIdleLine(trimmed, "Active File");
        const nextNonEmpty = lines.slice(i + 1).find((l) => l.trim().length > 0)?.trim();
        if (headerCandidate.nextFile !== "Active File" && nextNonEmpty === "<<<<<<< SEARCH") {
          currentFile = headerCandidate.nextFile;
          state = "IDLE";
          currentSearch = [];
          currentReplace = [];
          continue;
        }
        currentSearch.push(line);
      }
    } else if (state === "REPLACE") {
      if (trimmed === ">>>>>>> REPLACE") {
        const sText = currentSearch
          .join("\n")
          .replace(/^```[a-zA-Z]*\n/, "")
          .replace(/\n```$/, "");
        const rText = currentReplace
          .join("\n")
          .replace(/^```[a-zA-Z]*\n/, "")
          .replace(/\n```$/, "");

        blocks.push({
          id: String(index++),
          file: currentFile,
          status: "match",
          search: sText,
          replace: rText,
          changeType: sText.trim() === "" ? "CREATE" : "EDIT",
        });

        state = "IDLE";
        currentFile = "Active File";
      } else {
        currentReplace.push(line);
      }
    }
  }

  parseCreateOverwrites(rawText, blocks, index);

  console.log(`[Parser] Final returned blocks:`, blocks);
  return blocks;
}

/**
 * Parses a Discovery Mode response: a plain list of file paths the AI says
 * it needs to see, one per line, formatted "- path/to/file.ext — reason".
 * Only the path is extracted; the reason is for the human reading the
 * response, not for the app. Deliberately much simpler than
 * parseDiffBlocks — no state machine needed for a flat list.
 */
import {
  parseContextItem,
  getContextItemKey,
  extractContextItemsFromText,
} from "../../../types/contextSelection";

export function parseFileList(
  rawText: string,
  validFiles?: string[],
): string[] {
  if (!rawText || !rawText.trim()) return [];

  const validSet =
    validFiles && validFiles.length > 0 ? new Set(validFiles) : null;
  const files: string[] = [];

  const addParsedItem = (candidate: string) => {
    const item = parseContextItem(candidate);
    if (!item) return;

    const key = getContextItemKey(item);
    if (validSet) {
      if ((validSet.has(item.path) || validSet.has(key)) && !files.includes(key)) {
        files.push(key);
      }
    } else if (!files.includes(key)) {
      files.push(key);
    }
  };

  const lines = rawText.split(/\r\n|\n|\r/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (
      !line ||
      line.startsWith("```") ||
      line.toUpperCase() === "FILES NEEDED:"
    )
      continue;

    // Check for inline directives or mentions
    const inlineItems = extractContextItemsFromText(line);
    if (inlineItems.length > 0) {
      for (const item of inlineItems) {
        addParsedItem(getContextItemKey(item));
      }
      continue;
    }

    // Line with reasoning stripped: "- path/file.ext — reason"
    const cleanedLine = line
      .replace(/^(?:-\s*|\*\s*|\d+\.\s*)/, "")
      .replace(/\s*(?:—|--|-|:)\s*.*$/, "")
      .trim();

    if (cleanedLine) {
      addParsedItem(cleanedLine);
    }
  }

  return files;
}
