/**
 * The text of the Charbarg table, in English and in Persian.
 * `src/i18n/messages.ts` takes these in, so `t()` knows them.
 *
 * The Persian text comes from the approved design in design/tilework.
 * The lines the design does not have are marked "not in the design".
 */
export const charbargEn = {
  cb_dealer: "Dealer",
  cb_deck: "Deck",
  cb_last: "Last round",
  cb_deckA: "{0} cards left in the deck",
  cb_lastA: "Last round: the deck is empty",
  cb_tableA: "Cards on the table",
  cb_tap: "Tap a card",
  cb_ways: "{0} can capture in {1} ways",
  cb_way1: "{0} captures",
  cb_none: "{0} captures nothing",
  cb_stays: "This card captures nothing. It stays on the table.",
  cb_put: "Put it on the table",
  cb_take1: "Take 1 card",
  cb_takeN: "Take {0} cards",
  cb_pick: "Choose what to take",
  cb_youTook: "You took {0} cards",
  cb_youTook1: "You took 1 card",
  cb_youPut: "Your card stays on the table",
  // Not in the design: what another player did.
  cb_took: "{0} took {1} cards",
  cb_took1: "{0} took 1 card",
  cb_putBy: "{0}’s card stays on the table",
  cb_sur: "Sur",
  cb_surNow: "Sur!",
  cb_surText:
    "You cleared the table. A sur is 5 points at the end of the hand.",
  // Not in the design: a sur of another player, and a sur that only
  // takes a sur away from another side.
  cb_surBy: "{0} made a sur",
  cb_surTextBy:
    "{0} cleared the table. A sur is 5 points at the end of the hand.",
  cb_surOff: "Sur cancelled",
  cb_surOffText:
    "You cleared the table. It cancels 1 sur of another side. Nobody gets a sur.",
  cb_surOffTextBy:
    "{0} cleared the table. It cancels 1 sur of another side. Nobody gets a sur.",
  cb_cards: "{0} cards",
  cb_cards1: "1 card",
  cb_surs: "{0} surs",
  cb_sur1: "1 sur",
  cb_surA: "{0}: {1} cards won, {2} surs",
  cb_count: "The count",
  cb_rClubs: "Most clubs",
  cb_nClubs: "{0} clubs",
  cb_nClubs1: "1 club",
  cb_r10: "Ten of diamonds",
  cb_r2: "Two of clubs",
  cb_rA: "Aces",
  cb_rJ: "Jacks",
  cb_rSur: "Surs",
  cb_lastTake:
    "{0} made the last capture and took the {1} cards left on the table.",
  cb_lastTake1:
    "{0} made the last capture and took the 1 card left on the table.",
  // Not in the design: I took them, and nobody captured in the hand.
  cb_lastTakeYou:
    "You made the last capture and took the {0} cards left on the table.",
  cb_lastTakeYou1:
    "You made the last capture and took the 1 card left on the table.",
  cb_cMatch: "Match",
  // Not in the design, from here to the end of "per shodam": a player
  // stops the hand because their side has 62 points or more for sure.
  cb_psSay: "Say per shodam",
  cb_psTag: "per shodam",
  cb_psText:
    "The hand stops and the points are counted. The side with the most points wins the match.",
  cb_psAnd: "{0} and say per shodam",
  // The place of these two is one short line.
  cb_psMay: "You may say per shodam",
  cb_outHint: "Played to the last card",
  cb_psYou: "You said per shodam",
  cb_psBy: "{0} said per shodam",
  cb_psWith: "With {0}. Only the cards won so far count.",
  cb_rClubs7: "7 clubs or more",
  cb_psLevel:
    "The best sides are level. Nothing is counted, and the hand goes on. Nobody may say per shodam again in this hand.",
  cb_psOn: "The hand goes on in {0} seconds",
  cb_psOn1: "The hand goes on in 1 second",
  cb_psSheet:
    "{0} said per shodam in hand {1}. The hand stopped there and was counted.",
  cb_psSheetYou:
    "You said per shodam in hand {0}. The hand stopped there and was counted.",
  cb_psEnd: "{0} said per shodam: the last hand was stopped and counted.",
  cb_psEndYou: "You said per shodam: the last hand was stopped and counted.",
  cb_outNote:
    "The best sides were level. This hand is played to its last card: nobody may say per shodam.",
  // Not in the design: the end of a match with no teams.
  cb_wonYou: "You won the match",
  cb_wonBy: "{0} won the match",
  // Not in the design: leaving a match where everyone plays alone.
  cb_lvStake:
    "The result still counts for you. The stake is {0} a player: if you win, each other player owes you {0}. If you lose, you owe {0} to the winner.",
  cb_leftRule: "A player who leaves owes the stake to each other player.",
};

export const charbargFa: Record<keyof typeof charbargEn, string> = {
  cb_dealer: "پخش‌کننده",
  cb_deck: "مانده",
  cb_last: "پخش آخر",
  cb_deckA: "{0} برگ در دسته مانده",
  cb_lastA: "پخش آخر: دسته تمام شده",
  cb_tableA: "برگ‌های روی زمین",
  cb_tap: "یک برگ انتخاب کنید",
  cb_ways: "{0} به {1} شکل برمی‌دارد",
  cb_way1: "{0} برمی‌دارد",
  cb_none: "{0} چیزی برنمی‌دارد",
  cb_stays: "این برگ چیزی برنمی‌دارد و روی زمین می‌ماند.",
  cb_put: "بگذار روی زمین",
  cb_take1: "۱ برگ را بردار",
  cb_takeN: "{0} برگ را بردار",
  cb_pick: "کدام را برمی‌دارید؟",
  cb_youTook: "{0} برگ برداشتید",
  cb_youTook1: "۱ برگ برداشتید",
  cb_youPut: "برگ شما روی زمین ماند",
  cb_took: "{0} {1} برگ برداشت",
  cb_took1: "{0} ۱ برگ برداشت",
  cb_putBy: "برگِ {0} روی زمین ماند",
  cb_sur: "سور",
  cb_surNow: "سور!",
  cb_surText: "زمین را خالی کردید. سور، آخر این دور ۵ امتیاز دارد.",
  cb_surBy: "{0} سور زد",
  cb_surTextBy: "{0} زمین را خالی کرد. سور، آخر این دور ۵ امتیاز دارد.",
  cb_surOff: "سور باطل شد",
  cb_surOffText:
    "زمین را خالی کردید. با این کار یک سورِ طرف مقابل باطل شد و کسی سور نگرفت.",
  cb_surOffTextBy:
    "{0} زمین را خالی کرد. با این کار یک سورِ طرف مقابل باطل شد و کسی سور نگرفت.",
  cb_cards: "{0} برگ",
  cb_cards1: "۱ برگ",
  cb_surs: "{0} سور",
  cb_sur1: "۱ سور",
  cb_surA: "{0}: {1} برگ برده، {2} سور",
  cb_count: "شمارش",
  cb_rClubs: "بیشترین گشنیز",
  cb_nClubs: "{0} گشنیز",
  cb_nClubs1: "۱ گشنیز",
  cb_r10: "ده خشت",
  cb_r2: "دو گشنیز",
  cb_rA: "آس",
  cb_rJ: "سرباز",
  cb_rSur: "سور",
  cb_lastTake: "آخرین برداشت با {0} بود و {1} برگِ مانده روی زمین را هم برداشت.",
  cb_lastTake1: "آخرین برداشت با {0} بود و ۱ برگِ مانده روی زمین را هم برداشت.",
  cb_lastTakeYou:
    "آخرین برداشت با شما بود و {0} برگِ مانده روی زمین را هم برداشتید.",
  cb_lastTakeYou1:
    "آخرین برداشت با شما بود و ۱ برگِ مانده روی زمین را هم برداشتید.",
  cb_cMatch: "جمع",
  cb_psSay: "بگو پُر شدم",
  cb_psTag: "پُر شدم",
  cb_psText:
    "این دور همین‌جا تمام می‌شود و امتیازها شمرده می‌شود. طرفی که بیشترین امتیاز را دارد بازی را می‌برد.",
  cb_psAnd: "{0} و بگو پُر شدم",
  cb_psMay: "می‌توانید بگویید پُر شدم",
  cb_outHint: "تا آخرین برگ بازی می‌شود",
  cb_psYou: "گفتید پُر شدم",
  cb_psBy: "{0} گفت پُر شدم",
  cb_psWith: "با {0}. فقط برگ‌هایی که تا این‌جا برده شده شمرده می‌شود.",
  cb_rClubs7: "۷ گشنیز یا بیشتر",
  cb_psLevel:
    "بالاترین امتیازها مساوی است. چیزی حساب نمی‌شود و دور ادامه دارد. در این دور دیگر کسی نمی‌تواند بگوید پُر شدم.",
  cb_psOn: "ادامهٔ دور تا {0} ثانیهٔ دیگر",
  cb_psOn1: "ادامهٔ دور تا ۱ ثانیهٔ دیگر",
  cb_psSheet: "{0} در دور {1} گفت پُر شدم. دور همان‌جا تمام و شمرده شد.",
  cb_psSheetYou: "در دور {0} گفتید پُر شدم. دور همان‌جا تمام و شمرده شد.",
  cb_psEnd: "{0} گفت پُر شدم: دور آخر همان‌جا تمام و شمرده شد.",
  cb_psEndYou: "گفتید پُر شدم: دور آخر همان‌جا تمام و شمرده شد.",
  cb_outNote:
    "بالاترین امتیازها مساوی بود. این دور تا آخرین برگ بازی می‌شود و کسی نمی‌تواند بگوید پُر شدم.",
  cb_wonYou: "شما بازی را بردید",
  cb_wonBy: "{0} بازی را برد",
  cb_lvStake:
    "نتیجهٔ بازی همچنان به حساب شماست. شرط نفری {0} است: اگر ببرید، هر بازیکن دیگر {0} به شما بدهکار می‌شود. اگر ببازید، {0} به برنده بدهکار می‌شوید.",
  cb_leftRule:
    "کسی که وسط بازی می‌رود، به هر بازیکن دیگر یک شرط بدهکار می‌شود.",
};
