import { useState } from "react";
import { musicPolicySchema } from "../../supabase/functions/_shared/music";
import { Check, Note, Panel } from "../components/ui";
import { api } from "../lib/api";
import { useMusicPolicy } from "../lib/useMusicPolicy";
import { useTask } from "../lib/useTask";

export function GuestMusicPanel() {
  const { policy, unavailable, accept } = useMusicPolicy();
  const [pending, setPending] = useState<boolean | null>(null);
  const task = useTask();
  return (
    <Panel title="배경음악">
      <Check
        checked={pending ?? policy?.muted ?? false}
        disabled={!policy || task.busy}
        onChange={(muted) => {
          if (!policy) return;
          void task.run(
            async () => {
              setPending(muted);
              try {
                accept(
                  await api(
                    { action: "guest_music", payload: { muted, revision: policy.revision } },
                    musicPolicySchema,
                  ),
                );
              } finally {
                setPending(null);
              }
            },
            muted ? "직원 배경음악을 음소거했습니다." : "직원이 선택한 음악 설정을 다시 적용했습니다.",
          );
        }}
      >
        직원 배경음악 전체 음소거
      </Check>
      {unavailable && <Note error>음악 설정에 다시 연결하는 중입니다.</Note>}
      {task.notice && <Note error={task.failed}>{task.notice}</Note>}
    </Panel>
  );
}
