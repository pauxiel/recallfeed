"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Category } from "../feed-mix";
import type { PictureFormState } from "../picture-uploads";
import { addPictures, generatePictures } from "./actions";
import { PictureLibrary } from "./picture-library";
import { usePictureSession } from "./picture-session";

const FIELD = "block w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm";
const BUTTON =
  "rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60";
const MAX_SIDE = 1600;

/**
 * A smaller JPEG copy of a photo, at most 1600 pixels on its longest side, so it uploads quickly and
 * fits the server's size limit. A file the browser cannot read is sent as it is, and the server then
 * says whether it can use it.
 */
async function shrink(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    return blob ? new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

function Status({ state }: { state: PictureFormState }): ReactNode {
  return state ? (
    <p role="status" className={`text-sm ${state.ok ? "text-emerald-700" : "text-rose-700"}`}>
      {state.message}
    </p>
  ) : null;
}

/**
 * The Pictures tab: add pictures or make AI ones. Both land in the library with no card picked.
 * A keyword box then searches for the card a picture should appear on.
 */
export function PictureForms({ categories }: { categories: Category[] }): ReactNode {
  const { applyAdded } = usePictureSession();
  const [addState, addAction, adding] = useActionState<PictureFormState, FormData>(addPictures, null);
  const [aiState, aiAction, making] = useActionState<PictureFormState, FormData>(generatePictures, null);
  const [shrinking, setShrinking] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  useEffect(() => {
    const key = addState?.keys[0];
    if (key) {
      applyAdded(addState.keys);
      setFocusKey(key);
    }
  }, [addState, applyAdded]);

  useEffect(() => {
    const key = aiState?.keys[0];
    if (key) {
      applyAdded(aiState.keys);
      setFocusKey(key);
    }
  }, [aiState, applyAdded]);

  const onAdd = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setShrinking(true);
    const files = data.getAll("pictures").filter((entry): entry is File => entry instanceof File && entry.size > 0);
    data.delete("pictures");
    for (const file of await Promise.all(files.map(shrink))) {
      data.append("pictures", file);
    }
    setShrinking(false);
    startTransition(() => addAction(data));
  };

  return (
    <div className="space-y-6">
      <form onSubmit={(event) => void onAdd(event)} className="space-y-3">
        <label className="block text-sm text-gray-600">
          Up to 5 pictures
          <input
            type="file"
            name="pictures"
            accept="image/jpeg,image/png,image/webp,image/*"
            multiple
            required
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-full file:border file:border-gray-200 file:bg-white file:px-3 file:py-1 file:text-sm hover:file:bg-gray-100"
          />
        </label>
        <p className="text-xs text-gray-400">
          Pictures go to the library first. They do not appear on a card until you pick one.
        </p>
        <button type="submit" disabled={adding || shrinking} className={BUTTON}>
          {shrinking ? "Preparing…" : adding ? "Adding…" : "Add pictures"}
        </button>
        <Status state={addState} />
      </form>

      {categories.length > 0 ? (
        <form action={aiAction} className="space-y-3 border-t border-gray-200 pt-4">
          <label className="block text-sm text-gray-600">
            Make 3 AI pictures for
            <select name="category" defaultValue={categories[0]?.name} className={`${FIELD} mt-1`}>
              {categories.map((category) => (
                <option key={category.name} value={category.name}>
                  {category.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-gray-400">
            Calm, painted scenes that suit the category, with no people or words. Made by Cloudflare Workers AI; it
            takes a few seconds. They go to the library and do not appear on cards until you pick one.
          </p>
          <button type="submit" disabled={making} className={BUTTON}>
            {making ? "Making pictures…" : "Make AI pictures"}
          </button>
          <Status state={aiState} />
        </form>
      ) : null}

      <PictureLibrary focusKey={focusKey} />
    </div>
  );
}
