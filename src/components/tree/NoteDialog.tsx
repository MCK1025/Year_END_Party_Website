import { XIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { forestKinds, type TreeNote } from "../../../supabase/functions/_shared/forest";

export function NoteDialog({ note, close }: { readonly note: TreeNote; readonly close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`tree-note-dialog ${note.kind}`}
      aria-label="이야기 쪽지"
      onCancel={close}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          close();
      }}
    >
      <header className="tree-note-heading">
        <h2>{forestKinds[note.kind]}</h2>
        <button type="button" className="tree-note-close" aria-label="트리로 돌아가기" onClick={close}>
          <XIcon size={20} aria-hidden="true" />
        </button>
      </header>
      <p className="tree-note-body">{note.body}</p>
    </dialog>
  );
}
