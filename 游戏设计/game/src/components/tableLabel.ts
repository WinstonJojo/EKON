import { useSyncExternalStore } from 'react';

/**
 * Names the thing under the pointer. Objects on the table call show() and hide(); PointerLabel draws the words
 * beside the cursor. Kept outside React state so that sweeping across the table never re-renders the scene.
 */
export interface TableLabelText {
  title: string;
  note?: string;
}

let owner: string | null = null;
let current: TableLabelText | null = null;
const listeners = new Set<() => void>();

function set(nextOwner: string | null, next: TableLabelText | null) {
  if (owner === nextOwner && current?.title === next?.title && current?.note === next?.note) return;
  owner = nextOwner;
  current = next;
  listeners.forEach((notify) => notify());
}

export const tableLabel = {
  show(by: string, title: string, note?: string) {
    set(by, { title, note });
  },
  /** Only the object that put the words there takes them away: the pointer may already be on its neighbour */
  hide(by: string) {
    if (owner === by) set(null, null);
  },
  clear() {
    set(null, null);
  },
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};
const read = () => current;

export const useTableLabel = () => useSyncExternalStore(subscribe, read, read);
