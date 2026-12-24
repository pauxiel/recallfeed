"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { MAX_PICTURE_CARDS, libraryLabel } from "../pictures";

/** A picture in the library, as the page last knew it, plus later changes made on this visit. */
export type SessionPicture = { key: string; cardIds: string[] };

/** A library picture with the label the page shows. */
export type LabelledPicture = SessionPicture & { label: string };

type SessionValue = {
  library: LabelledPicture[];
  pictureUrlFor: (cardId: string) => string | null;
  applyAdded: (keys: readonly string[]) => void;
  applyAttach: (pictureKey: string, cardId: string, name: string, cardIds: readonly string[], unlinkedKeys: readonly string[]) => void;
  applyUnlink: (pictureKey: string, cardIds: readonly string[]) => void;
  applyDelete: (pictureKey: string) => void;
  /** New card lists for pictures whose cards were edited or deleted. */
  applyLinks: (links: readonly SessionPicture[]) => void;
};

const PictureSessionContext = createContext<SessionValue | null>(null);

/**
 * The visit's picture library. Link changes update it in place, so the feed keeps its order and the
 * library label updates without a new shuffle.
 */
export function PictureSession({
  initialLibrary,
  initialNames,
  children,
}: {
  initialLibrary: SessionPicture[];
  initialNames: Record<string, string>;
  children: ReactNode;
}): ReactNode {
  const [library, setLibrary] = useState(initialLibrary);
  const [names, setNames] = useState(initialNames);

  const applyAdded = useCallback((keys: readonly string[]) => {
    setLibrary((current) => {
      const known = new Set(current.map((item) => item.key));
      const added = keys.filter((key) => !known.has(key)).map((key) => ({ key, cardIds: [] as string[] }));
      return added.length === 0 ? current : [...added, ...current];
    });
  }, []);

  const applyAttach = useCallback(
    (pictureKey: string, cardId: string, name: string, cardIds: readonly string[], unlinkedKeys: readonly string[]) => {
      setNames((current) => ({ ...current, [cardId]: name }));
      setLibrary((current) =>
        current.map((item) => {
          if (item.key === pictureKey) {
            return { ...item, cardIds: [...cardIds] };
          }
          if (unlinkedKeys.includes(item.key) || item.cardIds.includes(cardId)) {
            return { ...item, cardIds: item.cardIds.filter((id) => id !== cardId) };
          }
          return item;
        }),
      );
    },
    [],
  );

  const applyUnlink = useCallback((pictureKey: string, cardIds: readonly string[]) => {
    setLibrary((current) => current.map((item) => (item.key === pictureKey ? { ...item, cardIds: [...cardIds] } : item)));
  }, []);

  const applyDelete = useCallback((pictureKey: string) => {
    setLibrary((current) => current.filter((item) => item.key !== pictureKey));
  }, []);

  const applyLinks = useCallback((links: readonly SessionPicture[]) => {
    if (links.length === 0) {
      return;
    }
    const byKey = new Map(links.map((link) => [link.key, link.cardIds]));
    setLibrary((current) => current.map((item) => (byKey.has(item.key) ? { ...item, cardIds: [...(byKey.get(item.key) ?? [])] } : item)));
  }, []);

  const value = useMemo<SessionValue>(() => {
    const labelled = library.map((item) => ({
      ...item,
      label: libraryLabel(item.cardIds, (id) => names[id] ?? "a card"),
    }));
    return {
      library: labelled,
      pictureUrlFor: (cardId: string) => {
        // Same rule as the server (pictureForLinkedCard): a picture over the cap shows on no card.
        const hit = labelled.find((item) => item.cardIds.length <= MAX_PICTURE_CARDS && item.cardIds.includes(cardId));
        return hit ? `/media/${hit.key}` : null;
      },
      applyAdded,
      applyAttach,
      applyUnlink,
      applyDelete,
      applyLinks,
    };
  }, [library, names, applyAdded, applyAttach, applyUnlink, applyDelete, applyLinks]);

  return <PictureSessionContext.Provider value={value}>{children}</PictureSessionContext.Provider>;
}

/** The visit's picture library. Only rendered inside {@link PictureSession}. */
export function usePictureSession(): SessionValue {
  const value = useContext(PictureSessionContext);
  if (!value) {
    throw new Error("Picture library is not available");
  }
  return value;
}
