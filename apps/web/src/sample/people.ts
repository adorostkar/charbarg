import type { Me, PublicUser } from "@charbarg/protocol";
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

/**
 * The sample people. With `me`, that person takes the place of Ali, so
 * the sample numbers read as the numbers of the person who is signed in.
 */
export function samplePeople(lang: Lang, me?: PublicUser): SamplePeople {
  const people = {} as SamplePeople;
  for (const id of Object.keys(NAMES) as SampleId[]) {
    people[id] = { id, name: NAMES[id][lang === "fa" ? 1 : 0] };
  }
  if (me) people.ali = { id: me.id, name: me.name };
  return people;
}

/** The person who is logged in, in the sample. */
export function sampleMe(lang: Lang): Me {
  return {
    ...samplePeople(lang).ali,
    email: "ali@example.com",
    // The sample person is the admin, so the admin page can be reviewed.
    role: "admin",
    locale: lang,
    guestTableId: null,
  };
}
