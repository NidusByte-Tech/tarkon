import { describe, expect, it } from "vitest";

import {
  charsPerSecond,
  modelLabel,
  type ComparisonResult,
} from "@/features/benchmark/comparison";
import type { InstalledModelManifest } from "@/lib/ipc/types";

const BASE: ComparisonResult = {
  modelId: "m",
  label: "m",
  text: "x".repeat(300),
  firstTextMs: 120,
  totalMs: 2000,
  error: null,
  done: true,
};

describe("model comparison helpers", () => {
  it("reports speed only for a finished, non-empty answer", () => {
    expect(charsPerSecond(BASE)).toBe(150);
    expect(charsPerSecond({ ...BASE, done: false })).toBeNull();
    expect(charsPerSecond({ ...BASE, text: "" })).toBeNull();
    expect(charsPerSecond({ ...BASE, totalMs: null })).toBeNull();
  });

  it("labels a model with its quantization when known", () => {
    const model = { repoId: "org/model-GGUF", quantization: "Q4_K_M" };
    expect(modelLabel(model as InstalledModelManifest)).toBe(
      "org/model-GGUF · Q4_K_M",
    );
    expect(
      modelLabel({ ...model, quantization: null } as InstalledModelManifest),
    ).toBe("org/model-GGUF");
  });
});
