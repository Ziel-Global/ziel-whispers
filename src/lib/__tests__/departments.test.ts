import { describe, it, expect } from "vitest";
import { mergeDepartmentOptions } from "@/hooks/useDepartments";

describe("mergeDepartmentOptions", () => {
  it("returns sorted configured departments when no legacy values exist", () => {
    expect(mergeDepartmentOptions(["Sales", "Engineering", "Design"])).toEqual([
      "Design",
      "Engineering",
      "Sales",
    ]);
  });

  it("merges configured and legacy departments without case-insensitive duplicates", () => {
    expect(
      mergeDepartmentOptions(
        ["Engineering", "Product"],
        ["engineering", "HR", null, undefined, "  ", "Product"]
      )
    ).toEqual(["Engineering", "HR", "Product"]);
  });

  it("returns empty array when both inputs are empty", () => {
    expect(mergeDepartmentOptions([], [])).toEqual([]);
  });
});
