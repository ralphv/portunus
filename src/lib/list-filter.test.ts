import { describe, expect, it } from "vitest";
import { EMPTY_LIST_FILTER, filterToRestore } from "./list-filter";

describe("filterToRestore", () => {
  const filter = { search: "bank", labels: ["Work"] };

  it("keeps the filter after a timer lock", () => {
    expect(filterToRestore("timer", filter)).toEqual(filter);
  });

  it("copies the labels instead of sharing the array", () => {
    expect(filterToRestore("timer", filter)?.labels).not.toBe(filter.labels);
  });

  it("drops the filter after a manual lock", () => {
    expect(filterToRestore("manual", filter)).toBeNull();
  });

  it("has nothing to restore when no filter was set", () => {
    expect(filterToRestore("timer", EMPTY_LIST_FILTER)).toBeNull();
  });

  it("keeps a search alone or labels alone", () => {
    expect(filterToRestore("timer", { search: "x", labels: [] })).toEqual({
      search: "x",
      labels: [],
    });
    expect(filterToRestore("timer", { search: "", labels: ["a"] })).toEqual({
      search: "",
      labels: ["a"],
    });
  });
});
