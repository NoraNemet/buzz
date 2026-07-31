import { resetChannelFilesPane } from "@/features/flowstart-files/useChannelFilesPane";
import { resetChannelFolderBindings } from "@/features/flowstart-files/lib/channelFolderBindings";
import { resetFileExistenceCache } from "@/features/flowstart-files/lib/fileExistenceCache";

/**
 * Clear all community-scoped `flowstart-files` state.
 *
 * Registered in `resetCommunityState()` per CLAUDE.md's rule that
 * module-level community-scoped singletons must be reset on community switch —
 * React's key-based remount clears component state but not module state, so
 * without this a channel's folder binding would leak into the next community.
 *
 * Deliberately a single entry point: it keeps the upstream touchpoint in
 * `useCommunityInit.ts` at one import and one call, no matter how many stores
 * this feature grows.
 *
 * Display preferences are *not* reset — they are device-level, matching
 * `threadViewModePreference.ts`.
 */
export function resetFlowstartFilesState(): void {
  resetChannelFolderBindings();
  resetChannelFilesPane();
  resetFileExistenceCache();
}
