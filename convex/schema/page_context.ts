import { v, type Infer } from "convex/values";

/** Visible non-sensitive editable field detected on the user's active browser tab. */
export const pageField = v.object({
  id: v.string(),
  label: v.string(),
  kind: v.string(),
  placeholder: v.optional(v.string()),
});
export type PageField = Infer<typeof pageField>;

/** Visible non-sensitive clickable element detected on the user's active browser tab. */
export const pageElement = v.object({
  id: v.string(),
  kind: v.string(),
  label: v.string(),
});
export type PageElement = Infer<typeof pageElement>;

/** Extra tab explicitly pinned by the user for cross-tab tasks. */
export const pinnedTabContext = v.object({
  tabId: v.number(),
  title: v.string(),
  url: v.string(),
  text: v.optional(v.string()),
  fields: v.optional(v.array(pageField)),
  elements: v.optional(v.array(pageElement)),
});
export type PinnedTabContext = Infer<typeof pinnedTabContext>;

/** Optional live context captured from the user's active Chrome browser tab. */
export const pageContext = v.object({
  url: v.string(),
  title: v.string(),
  selection: v.optional(v.string()),
  text: v.optional(v.string()),
  screenshotDataUrl: v.optional(v.string()),
  fields: v.optional(v.array(pageField)),
  elements: v.optional(v.array(pageElement)),
  pinnedTabs: v.optional(v.array(pinnedTabContext)),
  canAct: v.optional(v.boolean()),
});
export type PageContext = Infer<typeof pageContext>;
