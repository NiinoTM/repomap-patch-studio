interface PromptOptionsProps {
  includeSystemPrompt?: boolean;
  onIncludeSystemPromptChange?: (value: boolean) => void;
  includeRepoMap?: boolean;
  onIncludeRepoMapChange?: (value: boolean) => void;
  includeActiveFiles?: boolean;
  onIncludeActiveFilesChange?: (value: boolean) => void;
  enforceSearchReplace?: boolean;
  onEnforceSearchReplaceChange?: (value: boolean) => void;
  discoveryMode: boolean;
  onDiscoveryModeChange: (value: boolean) => void;
}

export function PromptOptions({
  includeSystemPrompt = true,
  onIncludeSystemPromptChange,
  includeRepoMap = true,
  onIncludeRepoMapChange,
  includeActiveFiles = true,
  onIncludeActiveFilesChange,
  enforceSearchReplace = true,
  onEnforceSearchReplaceChange,
  discoveryMode,
  onDiscoveryModeChange,
}: PromptOptionsProps) {
  return (
    <div className="space-y-2 text-xs text-zinc-300">
      <label className="flex items-center space-x-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={enforceSearchReplace}
          onChange={(e) => onEnforceSearchReplaceChange?.(e.target.checked)}
          className="accent-cyan-500 rounded"
        />
        <span>Enforce SEARCH/REPLACE blocks</span>
      </label>

      <label className="flex items-center space-x-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={includeSystemPrompt}
          onChange={(e) => onIncludeSystemPromptChange?.(e.target.checked)}
          className="accent-cyan-500 rounded"
        />
        <span>
          System Rules & Persona
          <span className="text-zinc-500"> — role, protocols & guardrails</span>
        </span>
      </label>

      <label className="flex items-center space-x-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={includeRepoMap}
          onChange={(e) => onIncludeRepoMapChange?.(e.target.checked)}
          className="accent-cyan-500 rounded"
        />
        <span>
          Repo Blueprint / Map
          <span className="text-zinc-500"> — symbol tree of repository</span>
        </span>
      </label>

      <label className="flex items-center space-x-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={includeActiveFiles}
          onChange={(e) => onIncludeActiveFilesChange?.(e.target.checked)}
          className="accent-cyan-500 rounded"
        />
        <span>
          Active File Contents
          <span className="text-zinc-500"> — selected files & snippets</span>
        </span>
      </label>

      <label className="flex items-center space-x-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={discoveryMode}
          onChange={(e) => onDiscoveryModeChange(e.target.checked)}
          className="accent-indigo-500 rounded"
        />
        <span>
          Discovery Mode
          <span className="text-zinc-500">
            {" "}
            — ask the AI which files it needs before sending any code
          </span>
        </span>
      </label>
    </div>
  );
}