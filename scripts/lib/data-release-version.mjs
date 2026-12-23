import { createHash } from "node:crypto";

/**
 * The public data version: one digest over every artifact in every stream.
 * The build and the server share this function, so the Trust page always shows
 * the version that was built. It reads no files. Importing the validator from
 * server code would pull the whole repository into the server bundle.
 *
 * Plain string order keeps the version the same in every language setting.
 *
 * @param {{ streams: Record<string, { artifacts: { path: string, sha256: string, records: number | null, bytes: number }[] }> }} release
 */
export function dataReleaseId({ streams }) {
  const lines = Object.entries(streams).flatMap(([stream, { artifacts }]) =>
    artifacts.map(({ path, sha256, records, bytes }) =>
      `${stream}\0${path}\0${sha256}\0${records}\0${bytes}`,
    ),
  );
  return `sha256:${createHash("sha256").update(lines.sort().join("\n")).digest("hex")}`;
}
