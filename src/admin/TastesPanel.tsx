import { useState } from "react";
import { type Dashboard, okSchema } from "../../supabase/functions/_shared/contracts";
import { Button, Check, Field, Note, Panel, Select } from "../components/ui";
import { api } from "../lib/api";
import { useTask } from "../lib/useTask";
import { useAdmin } from "./context";

type Taste = Dashboard["tastes"][number];
type EditableRow = Taste["results"][number] & { key: string };

function TasteEditor({ taste }: { readonly taste?: Taste }) {
  const { data, refresh } = useAdmin();
  const task = useTask();
  const questions = data.questions.filter((q) => q.active);
  const [question, setQuestion] = useState(taste?.question_id ?? questions[0]?.id ?? "");
  const [prompt, setPrompt] = useState(taste?.prompt ?? questions[0]?.prompt ?? "");
  const [approved, setApproved] = useState(true);
  const [draftRows, setDraftRows] = useState<EditableRow[] | null>(null);
  const results = draftRows ?? (taste?.results ?? []).map((row, i) => ({ ...row, key: `saved-${i}` }));
  const sourceChanged = Boolean(taste && question !== taste.question_id);
  const validQuestion = questions.some((q) => q.id === question);
  return (
    <Panel title={taste ? taste.prompt : "새로운 취향 질문"}>
      <form
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (sourceChanged || !validQuestion) return;
          void task.run(async () => {
            await api(
              {
                action: "taste",
                payload: {
                  ...(taste ? { id: taste.id } : {}),
                  question_id: question,
                  prompt,
                  results: taste ? results.map(({ label, count }) => ({ label, count })) : null,
                  approved: Boolean(taste) && approved,
                },
              },
              okSchema,
            );
            await refresh();
          });
        }}
      >
        <Select
          label="집계할 설문"
          value={question}
          disabled={task.busy}
          onChange={(id) => {
            setQuestion(id);
            setPrompt(
              id === taste?.question_id ? taste.prompt : (questions.find((q) => q.id === id)?.prompt ?? ""),
            );
          }}
        >
          <option value="">질문 선택</option>
          {questions.map((q) => (
            <option value={q.id} key={q.id}>
              {q.prompt}
            </option>
          ))}
        </Select>
        <Field
          label="직원에게 보여줄 질문"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          maxLength={200}
          required
        />
        {taste && !sourceChanged && (
          <>
            <p className="small">
              자동 집계 결과를 확인하고, 유사한 자유 입력은 합쳐주세요. 활성 직원의 저장된 답변을 집계합니다.
            </p>
            {results.map((r, i) => (
              <div className="grid-two" key={r.key}>
                <Field
                  label={`항목 ${i + 1}`}
                  value={r.label}
                  onChange={(e) => {
                    setDraftRows(results.map((v, n) => (n === i ? { ...v, label: e.target.value } : v)));
                  }}
                  required
                />
                <div className="actions">
                  <Field
                    label="인원"
                    type="number"
                    value={r.count}
                    min={0}
                    max={100}
                    onChange={(e) => {
                      setDraftRows(
                        results.map((v, n) => (n === i ? { ...v, count: Number(e.target.value) } : v)),
                      );
                    }}
                  />
                  <Button
                    variant="secondary"
                    aria-label={`항목 ${i + 1} 삭제`}
                    onClick={() => {
                      setDraftRows(results.filter((_, n) => n !== i));
                    }}
                  >
                    제외
                  </Button>
                </div>
              </div>
            ))}
            <Button
              variant="secondary"
              onClick={() => {
                setDraftRows([...results, { label: "", count: 0, key: crypto.randomUUID() }]);
              }}
            >
              항목 추가
            </Button>
          </>
        )}
        {taste && (
          <>
            {sourceChanged && (
              <Note>집계할 설문이 바뀌었습니다. 최신 답변으로 다시 집계한 뒤 검수해주세요.</Note>
            )}
            <Button
              variant="secondary"
              busy={task.busy}
              disabled={!validQuestion || !prompt.trim()}
              onClick={() =>
                void task.run(async () => {
                  await api(
                    {
                      action: "taste",
                      payload: {
                        id: taste.id,
                        question_id: question,
                        prompt,
                        results: null,
                        approved: false,
                      },
                    },
                    okSchema,
                  );
                  await refresh();
                  setDraftRows(null);
                  setApproved(true);
                }, "최신 답변으로 다시 집계했습니다.")
              }
            >
              최신 답변으로 다시 집계
            </Button>
            <Check checked={approved && !sourceChanged} onChange={setApproved} disabled={sourceChanged}>
              집계와 표기를 확인하고 검수 결과를 저장할 때 공개를 승인합니다.
            </Check>
          </>
        )}
        <Button type="submit" busy={task.busy} disabled={sourceChanged || !validQuestion}>
          {taste ? "검수 결과 저장" : "응답 자동 집계하기"}
        </Button>
        {task.notice && <Note error={task.failed}>{task.notice}</Note>}
      </form>
    </Panel>
  );
}
export function TastesPanel() {
  const { data } = useAdmin();
  return (
    <div className="grid-two">
      <TasteEditor />
      {data.tastes.map((t) => (
        <TasteEditor key={JSON.stringify(t)} taste={t} />
      ))}
    </div>
  );
}
