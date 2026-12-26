import {
  solveGlobalExactPicking,
  type GlobalExactPickingInput,
  type GlobalExactPickingProgress,
  type GlobalExactPickingResult,
} from "@/modules/picking";

type WorkerRequest = GlobalExactPickingInput;
type WorkerResponse =
  | { progress: GlobalExactPickingProgress }
  | { result: GlobalExactPickingResult }
  | { error: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

workerScope.onmessage = (event) => {
  try {
    workerScope.postMessage({
      result: solveGlobalExactPicking(event.data, (progress) => {
        workerScope.postMessage({ progress });
      }),
    });
  } catch (error) {
    workerScope.postMessage({
      error: error instanceof Error
        ? error.message
        : "Terjadi kesalahan saat menghitung rekomendasi picking.",
    });
  }
};
