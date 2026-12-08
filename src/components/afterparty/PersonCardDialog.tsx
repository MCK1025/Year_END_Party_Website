import type { tasteCardsSchema } from "../../../supabase/functions/_shared/contracts";
import { CardDialog } from "../CardDialog";

type PersonCard = ReturnType<typeof tasteCardsSchema.parse>["cards"][number];

export function PersonCardDialog({ card, close }: { readonly card: PersonCard; readonly close: () => void }) {
  return (
    <CardDialog
      heading={
        <>
          {card.name} <span>{card.department}</span>
        </>
      }
      close={close}
    >
      <dl>
        {card.answers.map((answer) => (
          <div className="taste-answer" key={answer.id}>
            <dt>{answer.question}</dt>
            <dd>{answer.answer}</dd>
          </div>
        ))}
      </dl>
    </CardDialog>
  );
}
