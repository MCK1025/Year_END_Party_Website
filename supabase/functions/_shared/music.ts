import { z } from "zod";

export const musicPolicySchema = z.object({ muted: z.boolean(), revision: z.number().int().nonnegative() });
