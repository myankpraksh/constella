import { v } from "convex/values";

export const journalSourceValidator = v.union(
  v.literal("telegram"),
  v.literal("github"),
  v.literal("manual"),
  v.literal("system"),
);

export const journalKindValidator = v.union(
  v.literal("progress"),
  v.literal("milestone"),
  v.literal("decision"),
  v.literal("blocker"),
  v.literal("lesson"),
);

export const assetSourceValidator = v.union(
  v.literal("telegram"),
  v.literal("github"),
  v.literal("upload"),
  v.literal("elevenlabs"),
  v.literal("renderer"),
  v.literal("manual"),
);

export const assetKindValidator = v.union(
  v.literal("image"),
  v.literal("video"),
  v.literal("audio"),
  v.literal("file"),
  v.literal("rendered_video"),
);

export const assetPurposeValidator = v.union(
  v.literal("evidence"),
  v.literal("narration"),
  v.literal("render"),
  v.literal("thumbnail"),
  v.literal("other"),
);

export const requestedAssetKindValidator = v.union(
  v.literal("image"),
  v.literal("video"),
  v.literal("image_or_video"),
  v.literal("any"),
);

export const runStatusValidator = v.union(
  v.literal("collecting"),
  v.literal("selecting_story"),
  v.literal("waiting_for_asset"),
  v.literal("scripting"),
  v.literal("generating_audio"),
  v.literal("rendering"),
  v.literal("awaiting_approval"),
  v.literal("publishing"),
  v.literal("published"),
  v.literal("measuring"),
  v.literal("failed"),
  v.literal("cancelled"),
);

export const approvalChannelValidator = v.union(
  v.literal("telegram"),
  v.literal("dashboard"),
  v.literal("system_test"),
);

export const publicationDestinationValidator = v.union(
  v.literal("public_journal"),
  v.literal("bluesky"),
);

export const publicationStatusValidator = v.union(
  v.literal("pending"),
  v.literal("published"),
  v.literal("failed"),
);

