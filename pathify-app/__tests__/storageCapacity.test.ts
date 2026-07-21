import {
  applyStorageCapacity,
  classifyStorageCapacity,
  LOW_STORAGE_RECOVERY_BYTES,
  LOW_STORAGE_WARNING_BYTES,
  storageHealthAfterSuccessfulWrite,
} from "@/utils/recording/storageCapacity";

describe("storage capacity policy", () => {
  it("enters low-space below the warning boundary", () => {
    expect(classifyStorageCapacity(LOW_STORAGE_WARNING_BYTES - 1)).toBe("low_space");
    expect(classifyStorageCapacity(LOW_STORAGE_WARNING_BYTES)).toBe("healthy");
  });

  it("uses a recovery boundary to prevent warning flapping", () => {
    expect(classifyStorageCapacity(LOW_STORAGE_RECOVERY_BYTES - 1, "low_space")).toBe("low_space");
    expect(classifyStorageCapacity(LOW_STORAGE_RECOVERY_BYTES, "low_space")).toBe("healthy");
  });

  it("treats unsupported or invalid samples as unknown", () => {
    expect(classifyStorageCapacity(null)).toBe("unknown");
    expect(classifyStorageCapacity(Number.NaN)).toBe("unknown");
    expect(classifyStorageCapacity(-1)).toBe("unknown");
    expect(classifyStorageCapacity(0)).toBe("low_space");
  });

  it("never lets a capacity sample clear critical write truth", () => {
    expect(applyStorageCapacity("write_failed", "healthy")).toBe("write_failed");
    expect(applyStorageCapacity("unavailable", "low_space")).toBe("unavailable");
    expect(applyStorageCapacity("healthy", "low_space")).toBe("low_space");
  });

  it("keeps known low capacity after a successful durable write", () => {
    expect(storageHealthAfterSuccessfulWrite("write_failed", "low_space")).toBe("low_space");
    expect(storageHealthAfterSuccessfulWrite("low_space", "unknown")).toBe("low_space");
    expect(storageHealthAfterSuccessfulWrite("write_failed", "unknown")).toBe("healthy");
  });
});
