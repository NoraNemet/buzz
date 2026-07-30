import assert from "node:assert/strict";
import test from "node:test";

import { resolveFilesPaneLayout } from "./filesPaneLayout.ts";

test("a wide window docks split, transparent, not single-panel", () => {
  assert.deepEqual(
    resolveFilesPaneLayout({ channelType: "stream", isOverlay: false }),
    {
      isSinglePanelView: false,
      layout: "split",
      transparentChrome: true,
    },
  );
});

test("a narrow window overlays standalone, opaque, single-panel", () => {
  assert.deepEqual(
    resolveFilesPaneLayout({ channelType: "stream", isOverlay: true }),
    {
      isSinglePanelView: true,
      layout: "standalone",
      transparentChrome: false,
    },
  );
});

test("a dm channel behaves like any other non-forum channel", () => {
  assert.deepEqual(
    resolveFilesPaneLayout({ channelType: "dm", isOverlay: true }),
    {
      isSinglePanelView: true,
      layout: "standalone",
      transparentChrome: false,
    },
  );
});

test("a forum channel type never reports single-panel view, even overlaid", () => {
  assert.deepEqual(
    resolveFilesPaneLayout({ channelType: "forum", isOverlay: true }),
    {
      isSinglePanelView: false,
      layout: "standalone",
      transparentChrome: false,
    },
  );
});

test("a forum channel type docks split like any other channel when not overlaid", () => {
  assert.deepEqual(
    resolveFilesPaneLayout({ channelType: "forum", isOverlay: false }),
    {
      isSinglePanelView: false,
      layout: "split",
      transparentChrome: true,
    },
  );
});

test("a null channel type is treated like a non-forum channel", () => {
  assert.deepEqual(
    resolveFilesPaneLayout({ channelType: null, isOverlay: true }),
    {
      isSinglePanelView: true,
      layout: "standalone",
      transparentChrome: false,
    },
  );
});
