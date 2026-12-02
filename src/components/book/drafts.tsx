import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useContext,
  useState,
} from "react";
import type { ForestPost } from "../../../supabase/functions/_shared/forest";
import { Button } from "../ui";

type Fields = {
  answers: Record<string, string>;
  consent: boolean;
  selected: string;
  reason: string;
  nomEditing: boolean;
  forestEditing: number | null;
  "body:new": string;
  [key: `body:${number}`]: string;
  "kind:new": ForestPost["kind"];
  [key: `kind:${number}`]: ForestPost["kind"];
};
type Cache = Partial<Fields>;
const Drafts = createContext<{ fields: Cache; update: Dispatch<SetStateAction<Cache>> } | null>(null);
export function EmployeeDrafts({ children }: { readonly children: ReactNode }) {
  const [fields, update] = useState<Cache>({});
  return <Drafts.Provider value={{ fields, update }}>{children}</Drafts.Provider>;
}
export function useHasUnsavedInput() {
  const drafts = useContext(Drafts);
  return Object.keys(drafts?.fields ?? {}).some((key) => key !== "nomEditing" && key !== "forestEditing");
}
export function DiscardUnavailableDrafts({
  matches,
  label,
}: {
  readonly matches: (key: string) => boolean;
  readonly label: string;
}) {
  const drafts = useContext(Drafts);
  if (!drafts || !Object.keys(drafts.fields).some(matches)) return null;
  return (
    <Button
      variant="secondary"
      onClick={() =>
        drafts.update((current) => {
          const next = { ...current };
          for (const key of Object.keys(current) as (keyof Fields)[]) {
            if (matches(key)) delete next[key];
          }
          return next;
        })
      }
    >
      {label}
    </Button>
  );
}
export function useDiscardForestDraft() {
  const shared = useContext(Drafts);
  return (id: number) =>
    shared?.update((current) => {
      const next = { ...current };
      delete next[`body:${id}`];
      delete next[`kind:${id}`];
      return next;
    });
}
function sameValue(a: Fields[keyof Fields], b: Fields[keyof Fields]) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, v]) => b[id] === v);
}
export function useBookDraft<K extends keyof Fields>(key: K, initial: Fields[K]) {
  const shared = useContext(Drafts);
  const [local, setLocal] = useState<Cache>({});
  const fields = shared?.fields ?? local;
  const update = shared?.update ?? setLocal;
  const value = fields[key] ?? initial;
  function withoutKey(current: Cache) {
    if (!(key in current)) return current;
    const next = { ...current };
    delete next[key];
    return next;
  }
  function set(next: Fields[K]) {
    update((current) => (sameValue(next, initial) ? withoutKey(current) : { ...current, [key]: next }));
  }
  function forget() {
    update((current) => (current[key] === value ? withoutKey(current) : current));
  }
  return [value, set, forget] as const;
}
