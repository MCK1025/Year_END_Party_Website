import { z } from "zod";

export const forestKindSchema = z.enum(["wish", "thanks", "regret"]);
const treeNoteSchema = z.object({
  id: z.number().int().positive().safe(),
  kind: forestKindSchema,
  body: z.string(),
});
export const forestPostSchema = treeNoteSchema.extend({ day: z.iso.date() });
export const forestListSchema = z.array(forestPostSchema);
export const forestTreeSchema = z.object({
  notes: z.array(treeNoteSchema),
  total: z.number().int().nonnegative(),
});
export type TreeNote = z.infer<typeof treeNoteSchema>;
export type ForestPost = z.infer<typeof forestPostSchema>;
export const forestKinds = {
  wish: "바라는 점",
  thanks: "고마운 점",
  regret: "아쉬운 점",
} as const;
