import assert from "node:assert/strict";
import test from "node:test";

import { resolveFilesPaneBodyState } from "./filesPaneBodyState.ts";

test("resolveFilesPaneBodyState returns unbound with no binding, regardless of query state", () => {
  assert.equal(
    resolveFilesPaneBodyState({
      hasBinding: false,
      isError: false,
      isEmpty: false,
    }),
    "unbound",
  );
  assert.equal(
    resolveFilesPaneBodyState({
      hasBinding: false,
      isError: true,
      isEmpty: true,
    }),
    "unbound",
  );
});

test("resolveFilesPaneBodyState returns missing on a query error, even when it also reports empty", () => {
  assert.equal(
    resolveFilesPaneBodyState({
      hasBinding: true,
      isError: true,
      isEmpty: false,
    }),
    "missing",
  );
  assert.equal(
    resolveFilesPaneBodyState({
      hasBinding: true,
      isError: true,
      isEmpty: true,
    }),
    "missing",
  );
});

test("resolveFilesPaneBodyState returns empty for a resolved, empty listing", () => {
  assert.equal(
    resolveFilesPaneBodyState({
      hasBinding: true,
      isError: false,
      isEmpty: true,
    }),
    "empty",
  );
});

test("resolveFilesPaneBodyState returns listing once bound with a non-empty, non-errored result", () => {
  assert.equal(
    resolveFilesPaneBodyState({
      hasBinding: true,
      isError: false,
      isEmpty: false,
    }),
    "listing",
  );
});
