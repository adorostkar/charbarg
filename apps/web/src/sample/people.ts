import {
  DEFAULT_PREFERENCES,
  HandLayout,
  type Me,
  type PreferenceChanges,
  type Preferences,
  type PublicUser,
} from "@charbarg/protocol";
import { useSyncExternalStore } from "react";
import type { Lang } from "../i18n/format.ts";

/*
 * Sample members: the same people as in the approved design.
 * A real member has one name. The sample gives each person a name in each
 * language, so the Persian pages can be reviewed with Persian names.
 */
const NAMES = {
  ali: ["Ali", "علی"],
  shirin: ["Shirin", "شیرین"],
  babak: ["Babak", "بابک"],
  mina: ["Mina", "مینا"],
  kaveh: ["Kaveh", "کاوه"],
  omid: ["Omid", "امید"],
  leila: ["Leila", "لیلا"],
  dariush: ["Dariush", "داریوش"],
  nasrin: ["Nasrin", "نسرین"],
  saman: ["Saman", "سامان"],
  roya: ["Roya", "رویا"],
  farhad: ["Farhad", "فرهاد"],
  neda: ["Neda", "ندا"],
  hamid: ["Hamid", "حمید"],
  sara: ["Sara", "سارا"],
  behrouz: ["Behrouz", "بهروز"],
  pari: ["Pari", "پری"],
  arash: ["Arash", "آرش"],
  golnar: ["Golnar", "گلنار"],
  yasaman: ["Yasaman", "یاسمن"],
  kian: ["Kian", "کیان"],
} as const;

export type SampleId = keyof typeof NAMES;
export type SamplePeople = Record<SampleId, PublicUser>;

/** The sample people, with their names in one language. */
export function samplePeople(lang: Lang): SamplePeople {
  const people = {} as SamplePeople;
  for (const id of Object.keys(NAMES) as SampleId[]) {
    people[id] = { id, name: NAMES[id][lang === "fa" ? 1 : 0] };
  }
  return people;
}

/*
 * The switches of the sample person (sounds, auto-play). There is no
 * server here, so the page keeps them while it is open. `sampleMe` reads
 * them. A sample page that shows the switches calls
 * `useSamplePreferences`: it draws the page again when one changes.
 */
let chosen: Preferences = startPreferences();
const watching = new Set<() => void>();

/**
 * What the sample person has when the page is loaded. The address can
 * say it, for a picture of one state: `?hand=fan`, `?auto=1`,
 * `?sounds=0`. Without them it is what a new person has.
 */
function startPreferences(): Preferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  const asked = new URLSearchParams(window.location.search);
  const hand = HandLayout.safeParse(asked.get("hand"));
  return {
    ...DEFAULT_PREFERENCES,
    ...(hand.success && { handLayout: hand.data }),
    ...(asked.get("auto") === "1" && { autoPlay: true }),
    ...(asked.get("sounds") === "0" && { sounds: false }),
  };
}

/** Set the switches of the sample person, as the server would. */
export function setSamplePreferences(changes: PreferenceChanges): void {
  chosen = { ...chosen, ...changes };
  for (const tell of watching) tell();
}

function watchPreferences(tell: () => void): () => void {
  watching.add(tell);
  return () => watching.delete(tell);
}

/**
 * For a sample page with the switches: what changes them. The save
 * never fails here.
 */
export function useSamplePreferences(): (
  changes: PreferenceChanges,
) => Promise<void> {
  useSyncExternalStore(watchPreferences, () => chosen);
  return saveSamplePreferences;
}

async function saveSamplePreferences(changes: PreferenceChanges) {
  setSamplePreferences(changes);
}

/** The person who is logged in, in the sample. */
export function sampleMe(lang: Lang): Me {
  return {
    ...samplePeople(lang).ali,
    email: "ali@example.com",
    // The sample person is the admin, so the admin page can be reviewed.
    role: "admin",
    locale: lang,
    preferences: chosen,
    guestTableId: null,
  };
}
