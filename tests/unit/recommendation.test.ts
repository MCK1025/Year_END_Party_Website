import { expect, it } from "vitest";
import { requestSchema } from "../../supabase/functions/_shared/requests";

it("accepts an optional nomination reason up to 300 characters", () => {
  const parse = (reason?: string) =>
    requestSchema.safeParse({
      action: "nominate",
      payload: { nominee_id: "00000000-0000-4000-8000-000000000001", reason },
    });
  for (const value of [undefined, "", "  ", "감사", "😀", "가".repeat(300)])
    expect(parse(value).success).toBe(true);
  expect(parse("가".repeat(301)).success).toBe(false);
});
