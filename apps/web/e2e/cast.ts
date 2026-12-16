/*
 * Everyone the browser stories make an account for, and the one story
 * file that makes it.
 *
 * The server gives a display name to one person only: a second account
 * with the same name is refused (`name_taken`). The groups of stories
 * run on one server, so no two stories may use the same name. This list
 * is the one place that says who has which name:
 *
 * - A new account needs a new line here, with a name that is not in the
 *   list. The same name twice is a type error.
 * - `newMember` refuses a name that is not in the list, or that belongs
 *   to another file. A story that makes an account in another way (the
 *   sign-up page, a guest) calls `claimName` first.
 * - A unit test (`test/e2eCast.test.ts`) reads the story files and
 *   fails if one of them has a name that this list gives to another.
 *
 * The voice stories run on a server of their own. They are in the list
 * all the same, so there is one rule and no exception to remember.
 */
export const CAST = {
  // The admin of every run. Every group signs in as this one.
  Ada: "server.ts",
  // The site: getting in, a guest.
  Sara: "site.spec.ts",
  Sina: "site.spec.ts",
  // Invites per person.
  Parvin: "invites.spec.ts",
  // Members invited from a list.
  Homa: "members.spec.ts",
  Jalal: "members.spec.ts",
  Tahereh: "members.spec.ts",
  // The host arranges the seats.
  Kambiz: "seats.spec.ts",
  Vida: "seats.spec.ts",
  Siavash: "seats.spec.ts",
  // A live connection that hangs.
  Jaleh: "waiting.spec.ts",
  // My account. Zari changes her name to Zarin.
  Zari: "account.spec.ts",
  Zarin: "account.spec.ts",
  Kimia: "account.spec.ts",
  // My switches for play.
  Niloufar: "account.spec.ts",
  // Hokm.
  Omid: "play.spec.ts",
  Leila: "play.spec.ts",
  Babak: "match.spec.ts",
  Mina: "match.spec.ts",
  Nader: "idle.spec.ts",
  Tara: "idle.spec.ts",
  Mahnaz: "shuffle.spec.ts",
  Javad: "shuffle.spec.ts",
  // Shelem.
  Roya: "shelem.spec.ts",
  Farhad: "shelem.spec.ts",
  Bahram: "shelem-stories.spec.ts",
  Neda: "shelem-stories.spec.ts",
  Hamid: "shelem-stories.spec.ts",
  Shahin: "shelem-stories.spec.ts",
  Kamran: "shelem-match.spec.ts",
  Parisa: "shelem-match.spec.ts",
  // Spades.
  Nasrin: "spades.spec.ts",
  Saman: "spades.spec.ts",
  Behrouz: "spades-stories.spec.ts",
  Taraneh: "spades-stories.spec.ts",
  Ramin: "spades-stories.spec.ts",
  Kourosh: "spades-stories.spec.ts",
  Dariush: "spades-match.spec.ts",
  Laleh: "spades-match.spec.ts",
  // Charbarg.
  Golnar: "charbarg.spec.ts",
  Kaveh: "charbarg.spec.ts",
  Maryam: "charbarg-match.spec.ts",
  Soroush: "charbarg-match.spec.ts",
  Elham: "charbarg-per-shodam.spec.ts",
  Farzad: "charbarg-per-shodam.spec.ts",
  Azadeh: "charbarg-per-shodam.spec.ts",
  // 21.
  Yasaman: "twenty-one.spec.ts",
  Kian: "twenty-one.spec.ts",
  Navid: "twenty-one-cards.spec.ts",
  Mahsa: "twenty-one-cards.spec.ts",
  Shahab: "twenty-one-cards.spec.ts",
  Ziba: "twenty-one-cards.spec.ts",
  Hooman: "twenty-one-cards.spec.ts",
  // Poker.
  Pari: "poker.spec.ts",
  Arash: "poker.spec.ts",
  Nahid: "poker-more.spec.ts",
  Sepehr: "poker-more.spec.ts",
  Dara: "poker-more.spec.ts",
  Peyman: "poker-pots.spec.ts",
  Setareh: "poker-pots.spec.ts",
  Shirin: "poker-pots.spec.ts",
  Shadi: "poker-debts.spec.ts",
  Farid: "poker-debts.spec.ts",
  // Voice.
  Simin: "voice/voice.spec.ts",
  Jamshid: "voice/voice.spec.ts",
  Nima: "voice/voice.spec.ts",
  Mona: "voice/voice.spec.ts",
} as const satisfies Record<string, string>;

/**
 * Why a story file may not use a name, or `null` if it may. `file` is
 * the path of the story file; only its end is compared.
 */
export function nameProblem(name: string, file: string): string | null {
  const owner = (CAST as Record<string, string>)[name];
  const here = file.replaceAll("\\", "/");
  if (owner === undefined) {
    return (
      `The name "${name}" is not in e2e/cast.ts. The server gives a name ` +
      "to one person only, so every account of the stories has its own " +
      "name there. Add a line with a name that no other story uses."
    );
  }
  if (!here.endsWith(`/${owner}`) && here !== owner) {
    return (
      `The name "${name}" belongs to ${owner} (see e2e/cast.ts). The ` +
      "server gives a name to one person only. Take another name for " +
      "this story and add it to the list."
    );
  }
  return null;
}
