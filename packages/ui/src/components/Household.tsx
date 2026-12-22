/**
 * Whether the server has the unified notes and mission links (core ADR 0027). A client may be
 * newer than the server it talks to; then the earlier screens stay as they were.
 */
import { useEffect, useState } from 'react';
import type { RobbieClient } from '@robbie-brain/sdk';
import { useSession } from '../session';
import { isMissingRoute } from '../notes';
import { NavItem } from './Nav';

/** One answer per client, so it is asked once per sign-in. */
const answers = new WeakMap<RobbieClient, Promise<boolean>>();

function ask(client: RobbieClient, spaceIds: string[]): Promise<boolean> {
  let answer = answers.get(client);
  if (!answer) {
    answer = client.listNotes(spaceIds, { limit: 1 }).then(
      () => true,
      (error: unknown) => {
        if (isMissingRoute(error)) return false;
        // Anything else says nothing about the server's age. Ask again next time.
        answers.delete(client);
        return true;
      },
    );
    answers.set(client, answer);
  }
  return answer;
}

/** Null while nobody knows yet. */
export function useHousehold(): boolean | null {
  const { client, spaceIds } = useSession();
  const [known, setKnown] = useState<{ client: RobbieClient; answer: boolean } | null>(null);

  useEffect(() => {
    if (!client || spaceIds.length === 0) return;
    let cancelled = false;
    void ask(client, spaceIds).then((answer) => {
      if (!cancelled) setKnown({ client, answer });
    });
    return () => {
      cancelled = true;
    };
  }, [client, spaceIds.join(',')]);

  return known && known.client === client ? known.answer : null;
}

export function NotesNavItems() {
  return useHousehold() === false ? (
    <>
      <NavItem to="/voice" icon="voice" label="Voice notes" />
      <NavItem to="/notes" icon="notes" label="Text notes" />
    </>
  ) : (
    <NavItem to="/notes" icon="notes" label="Notes" />
  );
}
