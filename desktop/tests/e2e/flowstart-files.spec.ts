import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { installMockBridge } from "../helpers/bridge";

/**
 * `flowstart-files`: the fork-local, read-only channel file viewer.
 *
 * See `docs/FLOWSTART_LOCAL_FILE_VIEWER.md` for what this feature is, the
 * full upstream touchpoint inventory, and how to remove it.
 *
 * Seeds the fork's own `window.__FLOWSTART_FILES_MOCK__` seam
 * (`src/features/flowstart-files/lib/mockFileSource.ts`) rather than
 * extending `src/testing/e2eBridge.ts` — that ~11,000-line upstream file is
 * deliberately untouched by this fork and throws on an unmocked command.
 */

const ENGINEERING_CHANNEL_ID = "1c7e1c02-87bb-5e88-b2da-5a7a9432d0c9";
const MOCK_ROOT = "/tmp/flowstart-demo";

// Mirrors helpers/bridge.ts's own DEFAULT_RELAY_WS_URL derivation, so the
// binding storage key matches whatever relay installMockBridge() actually
// seeds the default community with, whether or not BUZZ_E2E_RELAY_URL is set.
const RELAY_WS_URL = (
  process.env.BUZZ_E2E_RELAY_URL ?? "http://localhost:3000"
).replace(/^http/, "ws");

function seedMockFileSource(page: Page) {
  return page.addInitScript((root) => {
    (
      window as unknown as { __FLOWSTART_FILES_MOCK__?: unknown }
    ).__FLOWSTART_FILES_MOCK__ = {
      files: { "README.md": "# Demo", "src/app.ts": "export const a = 1;" },
      root,
    };
  }, MOCK_ROOT);
}

function seedFolderBinding(page: Page, channelId: string) {
  return page.addInitScript(
    ({ key, id, root }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          bindings: { [id]: { kind: "local", path: root } },
        }),
      );
    },
    {
      id: channelId,
      key: `buzz.flowstart.channelFolders.${RELAY_WS_URL}`,
      root: MOCK_ROOT,
    },
  );
}

async function emitEngineeringMessage(page: Page, content: string) {
  // Emitted before the channel is opened — a cold-load message, not a live
  // append — so there is no subscription race to wait out.
  await page.waitForFunction(
    () =>
      typeof (
        window as unknown as {
          __BUZZ_E2E_EMIT_MOCK_MESSAGE__?: unknown;
        }
      ).__BUZZ_E2E_EMIT_MOCK_MESSAGE__ === "function",
  );
  await page.evaluate((messageContent) => {
    (
      window as unknown as {
        __BUZZ_E2E_EMIT_MOCK_MESSAGE__?: (input: {
          channelName: string;
          content: string;
        }) => unknown;
      }
    ).__BUZZ_E2E_EMIT_MOCK_MESSAGE__?.({
      channelName: "engineering",
      content: messageContent,
    });
  }, content);
}

async function waitForMockLiveSubscription(page: Page, channelName: string) {
  await expect
    .poll(() =>
      page.evaluate(
        (name) =>
          window.__BUZZ_E2E_HAS_MOCK_LIVE_SUBSCRIPTION__?.({
            channelName: name,
          }) ?? false,
        channelName,
      ),
    )
    .toBe(true);
}

/**
 * Create a managed agent whose instruction text names a file under the bound
 * root, add it to `#engineering`, and return its pubkey.
 *
 * The agent is the vehicle for reaching a non-interactive markdown surface
 * *while a channel route is mounted*: its instruction pane is the only one of
 * the seven `interactive={false}` call sites that renders inside
 * `/channels/$channelId`, which is what makes the assertion below meaningful
 * rather than trivially true.
 */
async function addAgentWithInstruction(
  page: Page,
  channelName: string,
  agentName: string,
  systemPrompt: string,
): Promise<string> {
  await page.getByTestId(`channel-${channelName}`).click();
  await expect(page.getByTestId("chat-title")).toHaveText(channelName);
  const channelId = await page
    .getByTestId(`channel-${channelName}`)
    .getAttribute("data-channel-id");
  if (!channelId) {
    throw new Error(`Channel ${channelName} is missing a data-channel-id.`);
  }

  await page.waitForFunction(() =>
    Boolean(
      (window as unknown as { __BUZZ_E2E_INVOKE_MOCK_COMMAND__?: unknown })
        .__BUZZ_E2E_INVOKE_MOCK_COMMAND__,
    ),
  );

  return page.evaluate(
    async ({ id, name, prompt }) => {
      const invoke = (
        window as unknown as {
          __BUZZ_E2E_INVOKE_MOCK_COMMAND__?: (
            command: string,
            payload?: Record<string, unknown>,
          ) => Promise<{ agent?: { pubkey: string } }>;
        }
      ).__BUZZ_E2E_INVOKE_MOCK_COMMAND__;
      if (!invoke) throw new Error("Mock bridge is not installed.");

      const created = await invoke("create_managed_agent", {
        input: { name, spawnAfterCreate: true, systemPrompt: prompt },
      });
      const pubkey = created.agent?.pubkey;
      if (!pubkey) {
        throw new Error("Mock managed agent creation did not return a pubkey.");
      }

      await invoke("add_channel_members", {
        channelId: id,
        pubkeys: [pubkey],
        role: "bot",
      });
      await (
        window as unknown as {
          __BUZZ_E2E_QUERY_CLIENT__?: {
            invalidateQueries: () => Promise<void>;
          };
        }
      ).__BUZZ_E2E_QUERY_CLIENT__?.invalidateQueries();

      return pubkey;
    },
    { id: channelId, name: agentName, prompt: systemPrompt },
  );
}

async function openEngineeringFilesPane(page: Page) {
  await page.goto("/");
  await page.getByTestId("channel-engineering").click();
  await expect(page.getByTestId("chat-title")).toHaveText("engineering");
  await page.getByTestId("flowstart-files-toggle").click();
}

test.describe("flowstart-files: channel file viewer", () => {
  test("an unbound channel shows the empty state", async ({ page }) => {
    await installMockBridge(page);
    await openEngineeringFilesPane(page);

    await expect(page.getByTestId("flowstart-files-pane")).toBeVisible();
    const empty = page.getByTestId("flowstart-files-empty");
    await expect(empty).toBeVisible();
    await expect(empty).toContainText("No folder linked");
    await expect(page.getByTestId("flowstart-files-list")).toHaveCount(0);
  });

  test("a bound folder renders its tree listing", async ({ page }) => {
    await seedMockFileSource(page);
    await seedFolderBinding(page, ENGINEERING_CHANNEL_ID);
    await installMockBridge(page);
    await openEngineeringFilesPane(page);

    await expect(page.getByTestId("flowstart-files-list")).toBeVisible();

    // The default view is the tree, not the flat list: a seed of
    // `README.md` + `src/app.ts` renders one directory row (`src`) and one
    // file row (`README.md`) at the root — never two file rows.
    const rows = page.getByTestId("flowstart-file-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute("data-relpath", "src");
    await expect(rows.nth(0)).toContainText("src");
    await expect(rows.nth(1)).toHaveAttribute("data-relpath", "README.md");
    await expect(rows.nth(1)).toContainText("README.md");
  });

  test("clicking a file row opens the viewer with its contents", async ({
    page,
  }) => {
    await seedMockFileSource(page);
    await seedFolderBinding(page, ENGINEERING_CHANNEL_ID);
    await installMockBridge(page);
    await openEngineeringFilesPane(page);

    await page
      .getByTestId("flowstart-file-row")
      .filter({ hasText: "README.md" })
      .click();

    const viewer = page.getByTestId("flowstart-file-viewer");
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText("README.md");
    await expect(viewer).toContainText("# Demo");
  });

  test("a message naming a bound file renders a clickable chip", async ({
    page,
  }) => {
    await seedMockFileSource(page);
    await seedFolderBinding(page, ENGINEERING_CHANNEL_ID);
    await installMockBridge(page);

    await page.goto("/");
    await emitEngineeringMessage(page, "See `src/app.ts` for the entry point.");

    await page.getByTestId("channel-engineering").click();
    await expect(page.getByTestId("chat-title")).toHaveText("engineering");

    const chip = page.getByRole("button", { name: "Open src/app.ts" });
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("data-testid", "flowstart-file-chip");

    await chip.click();
    const viewer = page.getByTestId("flowstart-file-viewer");
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText("app.ts");
    await expect(viewer).toContainText("export const a = 1;");
  });

  test("a non-interactive markdown surface renders no chip", async ({
    page,
  }) => {
    await seedMockFileSource(page);
    await seedFolderBinding(page, ENGINEERING_CHANNEL_ID);
    await installMockBridge(page);
    await page.goto("/");

    const agentPubkey = await addAgentWithInstruction(
      page,
      "engineering",
      "Files Bot",
      "Read `src/app.ts` before answering.",
    );

    await waitForMockLiveSubscription(page, "engineering");
    await page.evaluate((pubkey) => {
      (
        window as unknown as {
          __BUZZ_E2E_EMIT_MOCK_MESSAGE__?: (input: {
            channelName: string;
            content: string;
            pubkey: string;
          }) => unknown;
        }
      ).__BUZZ_E2E_EMIT_MOCK_MESSAGE__?.({
        channelName: "engineering",
        content: "Check `src/app.ts` when you get a chance.",
        pubkey,
      });
    }, agentPubkey);

    // Guards the assertion below against passing vacuously: the same page,
    // the same channel route, and the same path resolve to a chip in the
    // timeline, so a chip count of zero in the panel is the `interactive`
    // gate doing its job rather than a surface that resolved nothing.
    await expect(page.getByTestId("flowstart-file-chip")).toHaveCount(1);

    await page
      .getByTestId("message-row")
      .filter({ hasText: "when you get a chance" })
      .locator("button")
      .first()
      .click();
    await expect(page.getByTestId("user-profile-panel")).toBeVisible();
    await page.getByTestId("user-profile-tab-runtime").click();
    await page.getByTestId("user-profile-agent-instruction-row").click();

    const instructions = page.getByTestId(
      "user-profile-agent-instructions-view",
    );
    await expect(instructions).toContainText("src/app.ts");
    await expect(instructions.getByTestId("flowstart-file-chip")).toHaveCount(
      0,
    );
  });
});
