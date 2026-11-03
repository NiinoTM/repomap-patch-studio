import { useAtomicStepper } from "../../hooks/useAtomicStepper";
import { BlueprintSuspendedBanner } from "./BlueprintSuspendedBanner";
import { AtomicStepTracker } from "./AtomicStepTracker";

export interface PromptStepperBannerProps {
  atomicStepper: ReturnType<typeof useAtomicStepper>;
  hasErrorsOrUnapplied: boolean;
  onCopyStepPrompt: () => void;
  onFinishAndGenerateTests: () => void;
  onDismiss: () => void;
  onExitExecution: (discard?: boolean) => void;
  onResume: () => void;
}

export function PromptStepperBanner({
  atomicStepper,
  hasErrorsOrUnapplied,
  onCopyStepPrompt,
  onFinishAndGenerateTests,
  onDismiss,
  onExitExecution,
  onResume,
}: PromptStepperBannerProps) {
  if (atomicStepper.steps.length === 0) return null;

  return (
    <div className="space-y-1.5">
      {!atomicStepper.isDismissed && (
        <div className="flex items-center justify-between px-1">
          <span className="text-[10px] uppercase font-bold text-zinc-400 tracking-wider">
            Mode: {atomicStepper.isBatchMode ? "Phase Batch" : "Single File"}
          </span>
          <button
            onClick={atomicStepper.toggleBatchMode}
            className="text-[10px] text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer underline underline-offset-2"
            title="Toggle between single-file atomic steps and cohesive phase batch steps"
          >
            Switch to {atomicStepper.isBatchMode ? "Single File" : "Phase Batch"}
          </button>
        </div>
      )}
      {atomicStepper.isDismissed ? (
        <BlueprintSuspendedBanner
          currentStepIndex={
            atomicStepper.isBatchMode
              ? atomicStepper.currentBatchIndex
              : atomicStepper.currentStepIndex
          }
          totalSteps={
            atomicStepper.isBatchMode
              ? atomicStepper.totalBatches
              : atomicStepper.totalSteps
          }
          progressPercent={atomicStepper.progressPercent}
          isBatchMode={atomicStepper.isBatchMode}
          onResume={onResume}
          onDiscard={() => onExitExecution(true)}
        />
      ) : (
        <AtomicStepTracker
          currentStep={atomicStepper.currentStep}
          currentStepIndex={
            atomicStepper.isBatchMode
              ? atomicStepper.currentBatchIndex
              : atomicStepper.currentStepIndex
          }
          totalSteps={
            atomicStepper.isBatchMode
              ? atomicStepper.totalBatches
              : atomicStepper.totalSteps
          }
          progressPercent={atomicStepper.progressPercent}
          isLastStep={atomicStepper.isLastStep}
          isFinished={atomicStepper.isFinished}
          hasErrorsOrUnapplied={hasErrorsOrUnapplied}
          currentPhase={atomicStepper.currentPhase}
          currentPhaseIndex={atomicStepper.currentPhaseIndex}
          totalPhases={atomicStepper.totalPhases}
          onCopyStepPrompt={onCopyStepPrompt}
          onNextStep={() => atomicStepper.nextStep()}
          onPrevStep={atomicStepper.prevStep}
          onAddAdHocStep={atomicStepper.addAdHocStep}
          onFinishAndGenerateTests={onFinishAndGenerateTests}
          onDismiss={onDismiss}
          onExitExecution={onExitExecution}
        />
      )}
    </div>
  );
}