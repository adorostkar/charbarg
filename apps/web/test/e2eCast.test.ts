import { describe, expect, test } from "vitest";
import { CAST, nameProblem } from "../e2e/cast.ts";

/*
 * The server gives a display name to one person only. The browser
 * stories of all groups run on one server, so no two story files may
 * make an account with the same name. `e2e/cast.ts` says who has which
 * name. This reads the story files and holds them to it, with no
 * browser and no server.
 */
const SOURCES = import.meta.glob<string>("../e2e/**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Every file of the stories, as "play.spec.ts" or "voice/voice.spec.ts". */
const STORIES = Object.entries(SOURCES).map(([path, source]) => ({
  file: path.replace("../e2e/", ""),
  source,
}));

/**
 * The names a story file makes accounts with: a person with an email and
 * a name, the helper `person("Name")`, and a name given to `claimName`.
 */
function namesIn(source: string): string[] {
  const found = [
    ...source.matchAll(/email:\s*[`"][^`"]+[`"],\s*name:\s*"([^"]+)"/g),
    ...source.matchAll(/\bperson\("([^"]+)"\)/g),
    ...source.matchAll(/\bclaimName\("([^"]+)"\)/g),
  ];
  return found.map((match) => match[1]!);
}

describe("the names of the accounts in the browser stories", () => {
  const files = STORIES.map(({ file }) => file);
  const used = STORIES.flatMap(({ file, source }) =>
    namesIn(source).map((name) => ({ file, name })),
  );

  test("every name is in the list, under the file that uses it", () => {
    const problems = used
      .map(({ file, name }) => nameProblem(name, file))
      .filter((problem) => problem !== null);
    expect(problems).toEqual([]);
  });

  test("no name of the list is left over, and no file of the list is gone", () => {
    const names = new Set(used.map(({ name }) => name));
    expect(Object.keys(CAST).filter((name) => !names.has(name))).toEqual([]);
    expect(Object.values(CAST).filter((file) => !files.includes(file))).toEqual(
      [],
    );
  });

  test("names differ by more than their capitals", () => {
    const lower = Object.keys(CAST).map((name) => name.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
  });

  test("a name of another story, or a name that is not in the list, is refused with the reason", () => {
    expect(nameProblem("Omid", "/repo/apps/web/e2e/play.spec.ts")).toBeNull();
    expect(nameProblem("Omid", "/repo/apps/web/e2e/poker.spec.ts")).toMatch(
      /"Omid" belongs to play\.spec\.ts/,
    );
    expect(nameProblem("Zal", "/repo/apps/web/e2e/play.spec.ts")).toMatch(
      /"Zal" is not in e2e\/cast\.ts/,
    );
    // A file of the same name in another folder is another file.
    expect(nameProblem("Nima", "/repo/apps/web/e2e/voice.spec.ts")).toMatch(
      /belongs to voice\/voice\.spec\.ts/,
    );
  });
});
