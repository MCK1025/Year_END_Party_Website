import { useCallback, useEffect, useState } from "react";
import { musicPolicySchema } from "../../supabase/functions/_shared/music";
import { supabase } from "./api";

export function useMusicPolicy() {
  const [policy, setPolicy] = useState<ReturnType<typeof musicPolicySchema.parse> | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const accept = useCallback((value: unknown) => {
    const parsed = musicPolicySchema.safeParse(value);
    if (!parsed.success) return;
    setPolicy((previous) => (previous && previous.revision >= parsed.data.revision ? previous : parsed.data));
    setUnavailable(false);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      const { data, error } = await supabase
        .from("guest_music_policy")
        .select("muted,revision")
        .eq("id", true)
        .abortSignal(controller.signal)
        .single();
      if (controller.signal.aborted) return;
      if (error) setUnavailable(true);
      else accept(data);
    }
    void refresh();
    const channel = supabase
      .channel("guest-music-policy")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "guest_music_policy" },
        ({ new: row }) => {
          if (!controller.signal.aborted) accept(row);
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && !controller.signal.aborted) void refresh();
      });
    const timer = window.setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      void supabase.removeChannel(channel);
    };
  }, [accept]);
  return { policy, accept, unavailable };
}
