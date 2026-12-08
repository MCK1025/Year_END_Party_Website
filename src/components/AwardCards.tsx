import { CaretRightIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { EventState } from "../../supabase/functions/_shared/contracts";
import { CardDialog } from "./CardDialog";
import { Panel } from "./ui";

const jobTitles = ["부장", "과장", "대리", "주임", "사원"];
function titleOrder(title: string) {
  const index = jobTitles.indexOf(title.trim());
  return index < 0 ? jobTitles.length : index;
}

export function AwardCards({ payload }: { readonly payload: EventState["payload"] }) {
  const nominees = payload.standings ?? (payload.winners ?? []).map((w) => ({ ...w, place: 1 }));
  const rows = [...nominees]
    .sort(
      (a, b) =>
        b.votes - a.votes ||
        titleOrder(a.department) - titleOrder(b.department) ||
        a.name.trim().localeCompare(b.name.trim(), "ko") ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 5);
  const [selectedId, select] = useState<string | null>(null);
  const selected = rows.find((row) => row.id === selectedId);
  useEffect(() => {
    if (!selected) select(null);
  }, [selected]);
  return (
    <div className="stack">
      <header className="page-heading">
        <p className="overline">With our gratitude</p>
        <h1>당신이 있어, 참 다행이었습니다.</h1>
        {rows.length > 0 && <p className="muted">동료의 카드를 눌러 추천 이유를 읽어보세요.</p>}
      </header>
      {rows.length === 0 ? (
        <Panel>
          <p className="empty">이번에는 집계된 추천이 없습니다.</p>
        </Panel>
      ) : (
        <ol className="award-list" aria-label="고마운 동료 순위">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="award-card"
                data-first={row.place === 1}
                aria-haspopup="dialog"
                onClick={() => select(row.id)}
              >
                <span className="award-place">{row.place}위</span>
                <span className="award-person">
                  <strong>{row.name}</strong>
                  <small>{row.department}</small>
                </span>
                <span className="award-votes">{row.votes}표</span>
                <CaretRightIcon aria-hidden="true" size={16} />
              </button>
            </li>
          ))}
        </ol>
      )}
      {selected && (
        <CardDialog heading={`${selected.name} · 추천 이유`} close={() => select(null)}>
          {selected.reasons.length > 0 ? (
            <ul className="award-reasons">
              {selected.reasons.map((reason, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Anonymous reasons can have identical text.
                <li key={`${index}-${reason}`}>{reason}</li>
              ))}
            </ul>
          ) : (
            <p className="empty">공개된 추천 이유가 아직 없습니다.</p>
          )}
        </CardDialog>
      )}
    </div>
  );
}
