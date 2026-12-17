# Charbarg web app

This is the website of Charbarg. It is built with React, TypeScript and Vite.

The design is in `design/tilework/`. `DESIGN.md` there states the rules.

## Run it

Run these in the repo root.

```sh
npm install
npm run cli -w @charbarg/server -- create-admin --email you@example.com --name "Your name"
npm run dev
```

- `create-admin` is needed once. It makes the first account, the admin.
  Everyone else joins by invite.
- `npm run dev` starts the server and the web app together. Open
  `http://localhost:5173` and sign in.
- The pages come from Vite. Vite passes everything under `/api` on to the
  server, so the browser sees one site, as it will behind nginx.
- Set `PORT` (server, 3000) or `WEB_PORT` (pages, 5173) for other ports.

To run only the web app, with no server: `npm run dev -w @charbarg/web`.
The gallery (`/gallery`) and the sample pages (`/sample`) work that way.

### Mail in development

With no mailer set, the server sends no mail. It writes each mail to a
file in `apps/server/data/mail/`. To follow an invite or to set a new
password, open the newest file there and open the link in it:

```sh
ls -t apps/server/data/mail | head -1
```

The link starts with the address of the pages (`http://localhost:5173`).

## The pages

| Address                  | Page                                                  |
| ------------------------ | ----------------------------------------------------- |
| `/signin`                | Sign in. Everyone who is not signed in lands here.    |
| `/forgot-password`       | Ask for a link to set a new password.                 |
| `/reset-password/:token` | Set a new password, from the link in the mail.        |
| `/join/:token`           | Make an account, from the link in an invite mail.     |
| `/guest/:token`          | Come in as a guest of one table, from a table invite. |
| `/`                      | The lobby.                                            |
| `/?invite=<address>`     | The lobby, with the invite form open for the address. |
| `/tables/:id`            | A table.                                              |
| `/stats`                 | The stats and leaderboard page.                       |
| `/debts`                 | Who owes whom: my accounts, and mark as paid.         |
| `/account`               | My account: name, password, switches, language.       |
| `/admin`                 | The admin settings. Only for the admin.               |
| `/gallery`               | Every component in every state. It needs no server.   |
| `/sample/...`            | The pages with sample data. They need no server.      |
| `/phone/...`             | Any of these in the phone preview.                    |

The site as an app on the home screen of a phone ("Add to Home
Screen"): `public/site.webmanifest` gives it its name, its icon and its
reach (the whole site, so no page shows a browser bar). There the phone
lays its status bar over the top of the page and fades the first lines
under it. `src/homeScreenApp.ts` marks the page (`is-app` on `<html>`),
and the styles (`.is-app` in `styles/base.css`) put a lapis band of 8 px
at the top edge, fixed: the status bar takes its colour, and nothing is
faded. The band is the element `.app-band` in `index.html`; every page
begins under it (`--app-top`). In a browser the band is not there.

The invites I sent (`listInvites`): one quiet line under the invite
form, in the lobby panel and in the invite sheet, says how many invites
to the site I have left ("3 of 5 site invites left"; for the admin "4
site invites sent · no limit for the admin"). The numbers come from
`allowance` (`left` and `limit`), so a number that the admin made
smaller never reads wrong. A member with none left, or with a number
of 0, reads that in place of the form to the site ("You have no invites
to the site left." / "You cannot invite to the site."). They can still
invite to their own table: with a table the form stays, for the table
only. `/sample/invites-some`, `/sample/invites-none` and
`/sample/invites-zero` show the three cases. Its link "Your invites" opens
a sheet with the list: the address, where the invite leads, when, and
what became of it (waiting, joined, played, expired, taken back). The
list shows only after a tap. The frame of the main pages asks for the
invites when a page opens and again after an invite was sent
(`useShell` in `src/site/pages.tsx`, `screens/lobby/Invites.tsx`).

To my table I can also choose members from a list
(`screens/lobby/MemberPicker.tsx`, `listTablePeople` and
`inviteMembers`): names with a mark for who is on the site now, several
at once, and under the button what happened with each (told on the
site, got an email, ...). The list is asked again every 15 seconds
while it shows. "Open and invite" in the new-table form opens a table
with this list. The sample pages play a small server for it
(`sample/members.ts`): a person on the site is told, the others get an
email, and the email to Hamid fails.

Before a match, the cloth says who plays with whom (`tableSides` of
the protocol: the people across from each other), and the host can
arrange the seats (`screens/table/moments/ArrangeSeats.tsx`,
`screens/table/arrange.ts`, `swapSeats` and `shuffleSeats`): a sheet
with the seats as large buttons, one column for each side. A tap on
two seats makes them change places, and "Mix seats" mixes them all.
The server sends no message of its own for a change: the frame of the
table reads it from the table before and the table after, and tells
the others that the host did it.

A person who is invited while they have the site open gets a note
(`invited` on their sockets). The lobby socket and the socket of a
table both give it to `api/invited.ts`, and `site/InvitedNotes.tsx`
shows the notes over every page behind the sign-in
(`screens/shell/InviteNotes.tsx`). A table I am invited to
(`you.invited`) stands first in the lobby with its mark.

The admin settings (`/admin`, `screens/admin/`): in the list of
members, the invites of a member are a link ("3 of 5": what is left of
the number that holds for them). It opens a sheet with what holds for
that member (the number, used, left, the last renewal), a choice
between the number of the site and a number of their own (0: cannot
invite to the site), and "Renew invites": the count starts again from
zero. The calls are `updateMember` and `renewMemberInvites`. On
`/sample/admin` the page keeps these changes itself, with no server.

My account (`/account`, `screens/account/AccountScreen.tsx`) is reached
from the account sheet, the star with my name in the top bar. Each
thing has its own box and its own button, so one change does not wait
for another:

- The name (`updateMe`). A name another person has is said at the name
  box. The new name shows at once in the bar, at open tables and in the
  lobby.
- The password (`changePassword`), with the current one. A current
  password that is not right is said at its box. After a change the
  other devices are signed out.
- The language. It is the same choice as the button in the bar, and it
  goes to the account.
- My settings for play, in the box "At the table": the sounds of the
  game, auto-play and the layout of my hand (`Me.preferences`, saved
  with `updateMe`). See below.
- The other devices (`getOtherLogins`, `endOtherLogins`): how many, and
  "Sign out everywhere else".
- The email address is shown and cannot be changed there.

A guest has no such page. A guest changes their name at the table: the
line that says where the result is kept ends with "Change my name",
which opens a small sheet (`GuestRenameForm` in
`screens/table/moments/Guest.tsx`, in the frame of every game).

`/sample/account` is the page with no server: there the names of the
other sample people are taken, and the current password is "charbarg".
The story `e2e/account.spec.ts` does all of it on the real server.

The settings for play belong to the person, not to a table: "Game
sounds" (on at the start), "Auto-play" (off at the start) and "My
cards", the layout of the hand (two rows at the start). One part
draws them, `ui/PlaySettings.tsx`. It stands on the account page, and
in the frame of every table (`TableShell`): in the panel behind the
handle on the phone, behind the button "Settings" of the bar on
desktop. A guest has them at the table.

A tap saves, with no button. `setPreferences` of the session
(`session/Session.tsx`) does it: the change shows at once, the saves go
to the server one after the other, and when one fails the old value is
back and the part says so in one line. So `me.preferences` is what the
account has, plus the changes that still wait for the server. A screen
gets `onSetPreferences`; a page that cannot save gives none, and then
the table has no place for the switches. The sample pages keep the
switches in the page while it is open (`useSamplePreferences` in
`sample/people.ts`).

A guest who left their table reads the goodbye page. There they can
ask the host for an invite to the site (`askHostForInvite`): one
button, and a line that says what became of it. The host gets an email
with a link to `/?invite=<address>`, and the lobby opens the invite
form with that address filled in, also after a sign-in on the way. The
login of a guest ends when their table closes, so on the goodbye page a
call that hears "not logged in" does not lead to the sign-in page
(`holdLoggedOut` in `src/api/client.ts`).

How the code is laid out:

- `src/screens/` has the screens. A screen takes all it shows as props and
  sends all the person does out through callbacks. It does not know where
  the data comes from. Each screen has its look in its own file.
- `src/site/` wires the screens to the server: `SiteRoutes.tsx` has the
  routes, `guards.tsx` says who may see what, `gettingIn.tsx` and
  `pages.tsx` give each screen its data and its callbacks.
- `src/api/` makes the calls. `call()` takes a call of `@charbarg/protocol`
  and checks the reply against its shape. A refusal has the code of the
  server, and `errorText.ts` has a text for every code, in both languages.
  `socket.ts` is a WebSocket that makes itself again when it breaks, and
  `useLive.ts` keeps the tables of the lobby and a table fresh over it.
  The server counts a seated person as there only while such a socket is
  open, so a page with a table on it must keep one open.
  A page holds one socket: the page of a table holds the socket of that
  table, and every other page behind the sign-in holds the lobby socket.
  The phone preview is the same page in a narrow box, so it holds the
  same one socket. The server keeps 3 sockets of one person at a table
  and 5 at the lobby (`SOCKETS_PER_PERSON`). One more closes the oldest
  with the close code 4409. That page then stops: it does not connect
  again by itself, because that would close the next page, and so on in
  turns. It says that the table (or Charbarg) is open in another tab,
  with one button that connects again here. A server that is full
  closes a new socket with 1013; the page then tries again by itself,
  with a longer wait each time. A login that ends closes the socket
  with 4401, and the page goes to the sign-in.
- `src/session/` knows who is signed in.
- `src/sample/` has sample data. The pages under `/sample` use it: the
  lobby, the stats page, the Hokm table in the middle of a hand, and the
  pages for getting in. They are for review, with no server.

The stats come from the server (`getStats`, `getLeaderboard`,
`getHistory`): my numbers per game, the leaderboard of the members for
all games or one, and my games that are over. The server sorts the
leaderboard and gives the first ten and my own row. The page computes
only the share of wins and the three sums at the top. The history comes
20 games at a time: five show, "See all games" shows the rest, and
"Older games" asks for the next part. `/sample/stats` shows the page
with the numbers of the design, `/sample/stats-empty` a new site, and
`/sample/stats-empty-me` a site where the others have played and I have
not.

Who owes whom comes from the server (`getAccounts`, `getAccount`,
`markPaid`): the box in the lobby, the page `/debts` with the games and
payments behind each amount, and "Mark as paid" for the person who is
owed. The pages show the amounts as the server sends them and compute
no debts. `/sample/debts`, `/sample/debts-empty` and `/sample/empty`
show them with sample data and with nothing owed.

A poker table is counted once, when it closes. It is one line of an
account (the kind `table`), with the words "Poker table" in the place
of "Won" or "Lost": the amount says which way it went. A tap on the
line opens the slip of the table in a sheet (`getTableAccounts`,
`screens/debts/TableSlip.tsx`): what each person bought in for, what
they left with, and who owes whom from that table. When bots won or
lost there, a note says that only what people lost to people is owed.
The story `e2e/poker-debts.spec.ts` plays such a table on the real
server until it closes. The Stats page shows a person's own gain or
loss at poker, as soon as a stay is over. It does not say that this is
what is owed.

A page that waits for its first live data is never blank. It shows one
quiet line, "Loading…" (`src/ui/Waiting.tsx`): the lobby under the bars
of the site, the page of a table alone on the page. A browser can wait
for a socket that hangs on the way for more than a minute and tells the
page nothing, so the page does not wait for the browser:

- A new connection has ten seconds until the server says its first
  word (`FIRST_WORD_LIMIT_MS` in `src/api/socket.ts`). After that it is
  given up and made again, with the growing waits, and the page says
  "The site cannot be reached" with the button "Try again".
- The list of tables also comes by a plain call (`listTables`), when
  the page opens, when the first try of the socket failed, and with
  "Try again". So the lobby shows its tables while its socket hangs,
  and follows the socket as soon as it comes.

Live play: `src/site/tableSocket.ts` keeps what the socket of a table
sends (the table, the newest step of the game, its end, the chat, the
last reaction) and sends what the person does. The table page gives it
to the Hokm table screen. Sit down, leave, start and invite are calls.

The Hokm table with sample data:

| Address                       | What it shows                                       |
| ----------------------------- | --------------------------------------------------- |
| `/sample/tables/t1`           | The table in the middle of a hand.                  |
| `/sample/tables/new`          | My own table before the game. The game starts here. |
| `/sample/tables/new?people=4` | The same with four people: arrange the seats.       |
| `/sample/moments/<name>`      | One moment of the table as a fixed picture.         |
| `/sample/bot-seat`            | The lobby when a bot plays in my seat at a table.   |
| `/sample/bot-busy`            | The same, while I sit at another table.             |
| `/sample/invited`             | The lobby with the note of an invite, and its mark. |
| `/sample/invited-two`         | Two invites at once, while I sit at my table.       |

`/sample/tables/new?seed=abc` deals the same cards each time. The moments
are for review and for the comparison with the mockup. Their names:

- `wait`: before the game, two seats are empty.
- `wait-bots`: before the game, bots took the empty seats.
- `wait-seated`: before the game, I sat down at the table of another host.
- `wait-watch`: before the game, I watch and can sit down.
- `wait-invited`: the same, and the host invited me.
- `invited`: in the middle of a hand, the note of an invite to another
  table. I sit here, so it has no way there.
- `watch`: a game in play, I watch.
- `guest`: I am a guest at the table.
- `seat-bot`: I was away too long, a bot plays in my seat, and I can
  take it back.
- `seat-left`: the same after I left the match myself.
- `seat-busy`: a bot plays in my seat, and I sit at another table.
- `deal`: the first Hakem is found.
- `trump`: I am the Hakem and choose the trump.
- `trump-wait`: another player is the Hakem and chooses.
- `trump-scene`: the trump was just named. The suit stands large in the
  middle, with who chose it.
- `trump-scene-move`: the second step. The suit goes to its corner.
- `hand-end`, `hand-end-kot`, `hand-end-hakem-koti`: the end of a hand.
- `match-end`, `match-end-no-stake`: the end of the match.
- `timeout-you`, `timeout-other`: the time of a player ran out, and the
  game played a card for them.
- `left-bot`: a player left, and a bot plays in the seat.
- `left-end`: a player left a table with no bots, and the match ended.
- `lost-connection`, `lost-connection-bots`: another player lost the
  connection, and the slip counts down the seat.
- `offline`: my own connection is lost.
- `last-minute`: a table with no turn timer, in the last minute of a
  turn of mine that took very long.
- `elsewhere`: the table is open in too many other tabs, and this page
  stopped. `/sample/elsewhere` is the same for the lobby.
- `back`: my connection is back.
- `away-end`: I was away too long at a table with no bots, and the
  match ended.

A player who left the table has a stamp on the star of the seat
(`src/ui/LeftStamp.tsx`), in every game. The seat does not also say it
in words. A seat that a bot took over has no stamp: it says "Bot" and
"for Mina". The score sheets say it with a small mark under the name.
`/sample/left-stamp` has the seat of a trick game; the seats of poker
and 21 are at `/sample/poker/moments/left` and
`/sample/twenty-one/moments/left`.

A card of my hand is played with two taps (`Hand` in
`src/ui/PlayingCard.tsx`): the first tap lifts it, the second plays it.
The hand keeps the lifted card itself and tells the game with `onLift`,
for the line "Tap the card again to play it". Charbarg, the 4 cards of
Shelem and the draw of poker choose first and play with a button, as
before: there the game holds what is chosen (`picked`).

When exactly one card can be played and there is nothing to choose, the
page lifts it by itself, for everybody: one tap plays it. A person who
turned on "Auto-play" (`Me.preferences.autoPlay`) gets it played after
a short wait, with a line beside their name. `src/ui/autoPlay.ts` has
the wait and the line. `Hand` does it for Hokm, Shelem and Spades, and
`CharbargCloth.tsx` for the last card of a Charbarg hand. The server
takes no part: the page sends the normal play. "The only card I can
play" in `design/tilework/DESIGN.md` has the rules.

My hand has three layouts, for a hand that is played with two taps
(Hokm, Shelem, Spades). Each person chooses one in the settings
(`Me.preferences.handLayout`: `big`, `fan` or `rows`; `rows` for a
person who never chose). The frame of a table (`TableShell`) gives it
to the hand with `HandLayoutContext`, and `Hand` lies in it:
`src/ui/handLayout.ts` and `src/ui/HandLayouts.css`. "The three layouts
of my hand" in `design/tilework/DESIGN.md` says what each one is.

A layout is higher than the plain row, and the cloth has a fixed
height. So the cloth measures the room that its middle needs
(`useHandFit` in `screens/table/TableCloth.tsx`) and sets `--hand-fit`
on itself: 1 is the full size of my hand, a smaller number makes its
cards smaller. The styles of the layouts read it.

Sample tables that set one layout each, for review, pictures and the
checks in a browser:

| Address                          | What it shows                       |
| -------------------------------- | ----------------------------------- |
| `/sample/hand/a/<cards>/<state>` | Big cards: bigger cards in one row. |
| `/sample/hand/b/<cards>/<state>` | Fan: an arc, like a hand of cards.  |
| `/sample/hand/c/<cards>/<state>` | Two rows when I hold more than 9.   |

- `<cards>` is `13` (Hokm), `12` (Shelem) or `8` (Hokm, later in a hand).
- `<state>` is `rest` (I lead and nothing is lifted), `lifted` (one card
  is lifted), `follow` (I must follow a suit, and the other cards are
  dimmed) or `only` (I must follow a suit and hold one card of it: the
  page lifts that card by itself). With no state the page shows `rest`.

Each page is a real table with no turn timer: the rules run in the
page and bots play the other seats, so the two taps play a card.
`src/sample/hand/` has the pages. Every sample table takes the settings
of the sample person in its address, for a picture of one state:
`?hand=fan`, `?auto=1`, `?sounds=0`.

The moments `trick-one` to `trick-four` (`/sample/moments/trick-four`)
are a trick of one to four cards. "The cards in the middle" in
`design/tilework/DESIGN.md` has the size of these cards, their fixed
order and the numbers.

In the code, `src/screens/table/` has the table. Each moment has its
parts and its look in its own files in `src/screens/table/moments/`.

`tableTimes.tsx` has the clocks of a table. Every turn of a person ends
at some time: with a turn timer after its seconds, with no turn timer
after `SiteInfo.idleTurnSeconds` (5 minutes). The cloth of a game shows
the countdown from `useCountdownFrom()` seconds before the end: the
last 8 with a timer, the last 60 with none, so that "No timer" still
feels like no timer. `useTimerTerms()` says the timer of a table in
words, and `durationWords()` a time ("5 minutes", "90 seconds"). The
frame gives the time of the site to all of them (`idleTurnSeconds` in
the props of a table screen). The sample games do not end a long turn:
only the real server does.

### The parts every game shares

A table screen of another game is built from these, and adds its own
folder under `src/screens/table/`:

- `tableScreen.ts`: `TableScreenProps`, what the page of a table gives to
  the screen of a game. Every screen takes the same props.
- `TableShell.tsx`: the frame around the cloth: the top bar, the panel
  behind the handle, the side boxes, the bottom row of the phone, the
  sheets (chat, invite, "Leave the table?") and the stamp of a reaction.
  The game gives it the score line, the score sheet and the cloth.
  A person who watches has no hand: the cloth of a game shows
  `parts.watchBrief` in that place. For a person whose seat a bot plays
  it offers the seat back; `standInGameSeat` in `seats.ts` gives the
  game seat to draw the cloth from for them.
- `TableCloth.tsx`: where things lie on a cloth with up to four sides.
  A game with another layout builds its cloth from `ui/Cloth.tsx`.
- `Seat.tsx`: a seat at a side, and my own row at the bottom.
- `common.ts`: the sides for 2, 3 or 4 seats, the order of a hand, the
  countdown.
- `teams.ts`: `useTeamWords`, how the two teams are named on this page:
  "We" and "They" for a player, "Team 1" and "Team 2" or the names of
  the players for a person who watches, and who won in words.
- `FramePlayer.ts`: shows the pictures of a game one after the other.
  Each game gives the function that makes its pictures.
- `moments/BeforeGame.tsx` (the table before a game), `moments/Watch.tsx`
  (what a person who watches reads), `moments/Notice.tsx` (a player who
  lost the connection or left, my own lost connection as a layer of the
  frame, and that I am back), `moments/Timeout.tsx` (the slip for a
  player whose time ran out: `useTimedOutStep` and `TimeoutSlip`, with
  the sentence of the game inside), `moments/Result.tsx` and
  `moments/Slip.tsx` (a result layer and a slip on the cloth).
- `src/site/tableScreens.tsx`: one line for each game that has a table
  screen. A game with no line shows the plain page of the table.

### The Charbarg table

`src/screens/table/charbarg/` has the table of Charbarg, for two, three
or four players. `charbargTable.ts` makes the pictures of a match from
the messages of the server. The text of the game is in `messages.ts`
there, and `src/i18n/messages.ts` takes it in.

| Address                           | What it shows                                |
| --------------------------------- | -------------------------------------------- |
| `/sample/charbarg/two`            | Two players, in the middle of a hand.        |
| `/sample/charbarg/four`           | Two teams, in the middle of a hand.          |
| `/sample/charbarg/three`          | Three players, each alone.                   |
| `/sample/charbarg/close`          | Two teams at 55 to 40: I may say per shodam. |
| `/sample/charbarg/new`            | My own table before the match, with bots.    |
| `/sample/charbarg/moments/<name>` | One moment of the table as a fixed picture.  |

The real rules run in the browser and bots play the other seats.
`/sample/charbarg/new?seats=2` (or `3`, `4`) sets the number of seats,
and `?seed=abc` deals the same cards each time. The moments: `two`,
`four`, `three`, `choose` (a card that captures in two ways), `stay` (a
card that captures nothing), `capture`, `sur`, `count` (the end of a
hand), `match-end`, `timeout-you` and `timeout-other` (the time of a
player ran out, and the game played a card for them), `seat-bot` (a
bot plays in my seat, and I watch from it), `wait`, `wait-two`.

"Per shodam": a player whose side has 62 points or more for sure may
stop the hand with the card they play. The moments for it: `per-shodam`
(the switch beside the button that plays the card, turned on),
`per-shodam-win` (the count of what each side has, and who wins),
`per-shodam-end` (the end of that match), `per-shodam-level` (the best
sides are level: the hand goes on), `play-out` (a hand that must be
played to its last card). The server decides who may say it: the page
shows the switch only for a play that the legal actions list with
`perShodam`.

### The 21 table

`src/screens/table/twenty-one/` has the table of 21. One game of the
server is one round, and the table goes on from round to round.
`twentyOneTable.ts` reads a round from the messages of the server: what
each seat does, what the table asks of me, who began the round in a seat.
The cloth is 21's own layout: the dealer on top, the other seats in a
grid, my hands at the bottom. The text is in `messages.ts` there.

| Address                             | What it shows                               |
| ----------------------------------- | ------------------------------------------- |
| `/sample/twenty-one/table`          | The table of the design. Rounds go on.      |
| `/sample/twenty-one/new`            | My own table. I play alone with the dealer. |
| `/sample/twenty-one/moments/<name>` | One moment as a fixed picture.              |

The real rules run in the browser. The other players follow a simple
plan: a table of 21 has no bots. The moments: `bet`, `insurance`, `play`,
`split` (four hands after splits), `end`, `refill` (out of chips), `next`
(I sat down in a round), `watch`, `away` (my seat was lost),
`timeout-you` and `timeout-other` (the time of a player ran out, and the
game stood for them), `full-insurance`, `full-play` and `full-end` (a
full table: five people who all hold cards), `wait`.
`/sample/twenty-one/table?from=insurance` or `?from=play` starts the
table at that moment of the round.

### The Shelem table

`src/screens/table/shelem/` has the table of Shelem. `shelemTable.ts`
makes the pictures of a match from the messages of the server: a
finished trick stays on the table for a moment, and so does the result
of a hand. When the three players before the dealer all pass, the cards
are dealt again and the dealer is not asked: the pad shows the three
passes for 1 second, then the cloth says "All three passed" for 2.5
seconds, then the bidding starts anew. The times are `SHELEM_ALL_PASSED`
in the protocol package, and the server holds the turn timer for as
long. What a person may call, put down or play comes from the
legal actions of the view. The rules and the scores are the server's.
The text of the game is in `messages.ts` there. A person whose seat a
bot holds sees the cloth from that seat (`standInGameSeat`): the bot at
the bottom, "for you", the partner across, "We" and "They". The Spades
table does the same.

`src/screens/table/bidding/` has what Shelem and Spades share: points
that may be below zero, the ivory pad with the calls, the controls on
the cloth, the countdown to the next hand, and `TimedOut.tsx`: the
shared slip for a player whose time ran out, with the sentence of the
game in it ("The game passed for you."). What the game did comes from
the events of that step (`lateAction` in `shelemTable.ts` and
`spadesTable.ts`).

| Address                         | What it shows                                       |
| ------------------------------- | --------------------------------------------------- |
| `/sample/shelem/play`           | The table of the design in the middle of a hand.    |
| `/sample/shelem/new`            | My own table before the game. The game starts here. |
| `/sample/shelem/moments/<name>` | One moment of the table as a fixed picture.         |

The real rules run in the browser and bots play the other seats.
`/sample/shelem/new?seed=abc` deals the same cards each time. The
moments: `wait`, `bid` (my call), `bid-wait` (another player calls),
`last-call` (nobody has bid, and the player before the dealer calls),
`all-passed` and `all-passed-note` (all three passed: the passes on the
pad, then the words on the cloth), `widow` (I put 4 cards down), `widow-wait`, `lead` (my first card makes
the trump), `play`, `watch` (a person who watches), `made` and `fail`
(the end of a hand), `match-end`, `match-end-lost`, `timed-out` and
`timed-out-other` (the time of a player ran out, and the slip says what
the game did for them).

### The Spades table

`src/screens/table/spades/` has the table of Spades, built like the
Shelem table. `spadesTable.ts` makes the pictures of a match from the
messages of the server. A seat whose team is 100 points or more behind
gets its cards face down: the person looks at them, or bids Blind Nil.
The spade mark in the corner says if spades are broken. The text of the
game is in `messages.ts` there.

| Address                         | What it shows                                       |
| ------------------------------- | --------------------------------------------------- |
| `/sample/spades/play`           | The table of the design in the middle of a hand.    |
| `/sample/spades/new`            | My own table before the game. The game starts here. |
| `/sample/spades/moments/<name>` | One moment of the table as a fixed picture.         |

The real rules run in the browser and bots play the other seats.
`/sample/spades/new?seed=abc` deals the same cards each time. The
moments: `wait`, `bid` (my bid), `bid-wait` (another player bids),
`blind` (Blind Nil, or look at my cards), `blind-wait`, `lead` (my lead,
spades not broken), `play`, `watch` (a person who watches), `end` and
`end-nil` (the end of a hand), `match-end`, `timed-out` and
`timed-out-other` (the time of a player ran out, and the slip says what
the game did for them).

### The poker table

`src/screens/table/poker/` has the table of poker: No-Limit Hold'em,
Pot-Limit Omaha and Five-Card Draw, with 2 to 9 seats. One game of the
engine is one hand. `pokerTable.ts` makes the pictures of a hand from
the messages of the server, and reads the score sheet of the table.
What a person may bet comes from the legal actions of the view. The
chips, the pots and the sheet are the server's. The text of the game is
in `messages.ts` there.

`src/site/pokerTable.tsx` makes the calls that only a table of hands
has: sit down at a chosen seat, buy in again, seat a bot, remove a bot.

| Address                        | What it shows                               |
| ------------------------------ | ------------------------------------------- |
| `/sample/poker/holdem`         | My own table of No-Limit Hold'em.           |
| `/sample/poker/omaha`          | My own table of Pot-Limit Omaha.            |
| `/sample/poker/five-card-draw` | My own table of Five-Card Draw.             |
| `/sample/poker/moments/<name>` | One moment of the table as a fixed picture. |

The real rules run in the browser and bots play the other seats. The
first hand starts with "Start the first hand". `?seed=abc` deals the
same cards each time. The moments: `play` (call or raise), `nine` (nine
seats, check or bet), `allin`, `show` (a showdown with a side pot),
`rebuy` (out of chips), `sit` (watching), `away` (away too long),
`omaha`, `draw`, `before` (my own table before the first hand),
`offline`, `late` (my time ran out), `lost` (another player lost the
connection), `stopped` (the table waits: a seat holds more chips than a
hand can take), `failed` (the next hand did not start), and `seats-2`,
`seats-3`, `seats-4`, `seats-5`, `seats-7`, `seats-8` (a full table of
each size). `?panel=open` opens the panel with the score sheet on the
phone.

### Voice at the table

`src/voice/` has voice: people who sit at a table talk to each other,
and people who watch listen. The sound goes through the voice service
that runs beside the server (LiveKit). See "Voice at the table" in
`apps/server/README.md` for who may talk, and `docs/deploy.md` for how
to turn it on.

- `useTableVoice(me, table)` is all a page needs. It gives the `voice`
  that the frame around the cloth shows (`TableVoice`), and the three
  things a person does: `onToggleMic`, `onToggleSound`, `onToggleMute`.
  It comes into the voice of the table when I sit at it or watch it,
  and leaves when I leave or the page goes away.
- `session.ts` has the rules, with no React and no sound in it.
  `livekit.ts` is the real connection. `text.ts` has the texts, in both
  languages.
- The microphone opens only after a tap on "Mic". "Mic off" closes it
  for real: the browser lets go of it. A page that is loaded again
  opens it again by itself only if the person had it on and the browser
  no longer asks. If the browser refuses, a note says so.
- A person who gives up the seat loses the microphone at once. The
  server takes the right to talk away as well, so a changed page gains
  nothing.
- A person I mute, and a table whose sound I turn off, are not sent to
  my browser at all.
- A browser holds sound back on a page that was just opened. The first
  tap anywhere lets it play.
- If the site runs without voice, or the voice service is down,
  `voice.usable` is `false` and `voice.note` says that voice is not
  available. A tap on "Mic" says it too. When the voice service comes
  back, the page finds it by itself.
- The library of LiveKit (`livekit-client`, Apache 2.0) is the one new
  package. It is about 150 KB on the wire. It is loaded only when a
  person opens a table with voice.

## Check it

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

## Check it in a real browser

These checks use Playwright. They are not part of `npm test`.
Get the browser once:

```sh
npx playwright install chromium
```

Then, in the repo root:

```sh
npm run e2e -w @charbarg/web
npm run e2e:match -w @charbarg/web
npm run e2e:shelem-match -w @charbarg/web
npm run e2e:spades-match -w @charbarg/web
npm run e2e:charbarg-match -w @charbarg/web
npm run e2e:voice -w @charbarg/web
npm run shots -w @charbarg/web
```

- `e2e` runs these groups of checks. It takes three to five minutes.
  - `checks` looks at the gallery and the sample pages: they open with no
    errors, the language switch, the phone and desktop layout, the phone
    preview, keyboard use and focus marks, reduced motion, and one card
    played at the Hokm table. It also builds the app and opens the built
    page under a page policy that allows only the site's own scripts
    (`script-src 'self'`): the app must run with no `eval` and no
    `new Function`. `src/zodConfig.ts` is why it does: it tells zod not
    to make its parsers with `new Function`.
  - `account` is "My account" on the real server: a new name, which
    shows at once at an open table and in the lobby, a new password (the
    old one fails, the new one works, a second browser is signed out),
    and "Sign out everywhere else".
  - `members` is the list of members in the invite sheet, on the real
    server: the host opens a private table with "Open and invite" and
    chooses two members. The one in the lobby is told and sits down
    from the note, with no reload. The one who does not have the site
    open gets the email and comes by its link. A member who sits at a
    table is invited to another one and reads the note over the table.
  - `seats` is the host who arranges the seats, on the real server: a
    host and two more people at a Hokm table. A swap makes two people
    partners, and the others read it with no reload. A mix changes the
    seats. A person who is not the host has no button and their call
    is refused. After the start the button is gone.
  - `waiting` is a page whose live connection hangs: the sockets of the
    site stay in "connecting" for ever. The lobby shows its tables from
    the plain call. With the plain call held too, it says that it
    waits, then that the site cannot be reached, and "Try again" asks
    again. The page of a table does the same and shows the table when
    the next try works. `npm run e2e:firefox -w @charbarg/web` runs the
    same story in Firefox (once: `npx playwright install firefox`).
  - `site` plays the real site against the real server: sign in, invite a
    member, sign up from the link in the mail, open a table, sit down from
    a second browser, the list of sent invites (an invite waits, then
    the person joined), leave, join as a guest, ask the host for an invite
    and open the link of that mail, set a new password, the admin
    settings, the language of the account.
  - `invites` is invites per person: the admin gives a member one
    invite, the member sends it and cannot send a second (the form goes,
    and the server refuses too); the admin renews, and the member sends
    again; the admin sets 0, and the form is replaced by "You cannot
    invite to the site.", while a guest to her own table stays possible.
  - `play` is live play on the real server: two people in two browsers,
    two bots and a person who watches play a hand of Hokm. It has the
    first Hakem, the trump choice, the chat, a reaction, a page that is
    lost and comes back, the end of the hand, and leaving the table.
    More stories (`shuffle.spec.ts`): a Hokm table opened with "Light
    shuffle" names it in the lobby row, on the page of a guest and at
    the table, and a hand is played with it. A Shelem table with rules
    of its own ("Only the bid", "Double at most") names them in its
    terms too.
  - `shelem` is live play of Shelem on the real server: two people, two
    bots and a person who watches. One person bids and wins the bidding,
    puts 4 cards down and leads. It has a page that is lost and comes
    back while the 4 cards are chosen and again in the middle of the
    hand, the end of the hand, and a watcher who never sees a card that
    is not on the table.
    Six short stories at tables of their own. They count on the cards
    of the first game of a table, which are the same in every run.
    A turn timer runs out and the game passes, puts 4 cards down and
    leads for the person, with a slip on both pages that says so each
    time. Four people play with no bots, two pass, and the game passes
    for the third: the pad shows the three passes, the cloth says "All
    three passed", the dealer is not asked, and the cards are dealt
    again. At another table the three pass three times over; the fourth
    time the game bids 90 for the third person, whose time ran out, and
    the dealer is asked. A player leaves a
    match with bots and takes the seat back. A player leaves a match
    with no bots and it ends for everyone. A person bids Shelem, then
    Blind Shelem twice, loses all three, and the match ends by the gap
    of 1165 points.
  - `spades` is live play of Spades on the real server: two people, two
    bots and a person who watches. One person bids a number, the other
    bids Nil. It has the spade mark, a page that is lost and comes back
    in the middle of the hand, the end of the hand with the Nil on it,
    and a watcher who never sees a card that is not on the table. The
    sample page plays on to the next hand.
    Four short stories at tables of their own. They count on the cards
    of the first game of a table, which are the same in every run.
    A turn timer runs out for a person whose cards are face down: the
    game turns the cards up, bids and plays a card for them, with a slip
    on both pages that says so each time. A player leaves a match with
    bots and takes the seat back. A player leaves a match with no bots
    and it ends for everyone. A Nil fails, then a Blind Nil fails with
    the result of the hand on the cloth, then a bid of 13 loses the
    match at 200 points below zero.
  - `charbarg` is Charbarg on the real server: two people in two
    browsers play a whole hand at a table for two, and a third person
    watches and never gets a card that a player holds. It has the chat,
    a reaction, a page that is lost and comes back, the count at the end
    of the hand, leaving, taking the seat back from the bot, and a table
    of three with a bot. At a table
    with a turn timer the time of a player runs out: the game plays a
    card, and both players read which. One person plays a hand against
    a bot with the site in Persian. It also plays a card on the sample
    page.
  - `twenty-one` is 21 on the real server. One person opens a table
    and plays a round alone against the dealer. A second person sits
    down in the middle of a round and plays from the next one. A third
    person watches and never gets the dealer's hidden card or the cards
    still to come. It has a page that is lost and comes back, the table
    in Persian, and leaving with the chips. At a table with a turn timer
    the time of a person runs out: the game stands for them, and in the
    next round they sit out. It also plays a round on the sample page,
    opens the phone preview, and checks that the table fits a short
    window that changes its size, with no "ResizeObserver loop" report
    from the browser. Then five stories with cards that are
    known before, because the server of the checks deals the same cards
    in every run: a person bets all the chips, loses and gets free
    chips; a double; insurance when the dealer shows an ace and has a
    Blackjack; a split of two sixes; and five people who play a round
    at one table. Each checks the cards, the chips and the score sheet
    on every page.
  - `poker` is poker on the real server. Two people and a bot play
    hands of Hold'em at a table opened with the form: a fold, a page
    that is lost and comes back in the middle of a hand, a person who
    watches and sits down during a hand, a showdown after all chips go
    in, out of chips and buying in again, and leaving in a hand. The
    score sheet adds up to zero all the way, and no message of the
    server gives anyone a hole card that was not turned face up. Then
    one hand of Omaha and one of Five-Card Draw. More stories, each at a
    table of its own: a hand with the page in Persian, a turn timer that
    runs out (the game checks, folds when it cannot check, and keeps the
    cards in the draw, and a slip says so), a guest who comes in by a
    table invite and plays a hand, a showdown with a side pot, and a pot
    that two players share. The stories count on the cards of the test
    server: each knows who holds what and who wins. It also plays the
    sample tables.
- `e2e:charbarg-match` lets two people play a whole match of Charbarg
  against each other, at a table of four with two bots, to 62 points,
  and start another. The cards are the same in every run, so the story
  knows the winner and the points after each hand. Two more stories
  are about "per shodam", which needs a side close to 62 points: at a
  table for two people, one says it in the fifth hand with the switch
  of the page, and both read the count, the end of the match and the
  score sheet; at a table with a bot, the bot says it and wins. The
  three run side by side. It takes about four minutes.
- The groups of `e2e` do not depend on whether the site has voice. They
  start the server without it. To run them on a site with voice, start
  the voice service of `e2e:voice` (see below) and give the server its
  settings, with the secret of `e2e/voice/service.ts`:

  ```sh
  VOICE_API_URL=http://127.0.0.1:7880 VOICE_URL=ws://127.0.0.1:7880 \
    VOICE_KEY=charbarg VOICE_SECRET=... npm run e2e -w @charbarg/web
  ```

- Every group signs in as the one admin of the run. The server keeps
  five lobby sockets of one person, so the admin page of a group waits
  on a page with no socket (`adminPage` in `e2e/people.ts`).
- The server gives a display name to one person only, and the groups
  run on one server. So every account of the stories has a name of its
  own: `e2e/cast.ts` lists every name with the story file that uses it.
  A new account needs a new line there. `newMember` refuses a name that
  is not in the list or that belongs to another file, and a unit test
  (`test/e2eCast.test.ts`) says so before any browser starts.
- `e2e:match` lets two people play a whole match of Hokm against each
  other, to the end, and start another. It takes about five minutes: a
  trick stays on the table for a moment, as it does for people.
- `e2e:idle` is a table with no turn timer where nobody plays. A turn
  may still not take for ever: the server ends it after
  `IDLE_TURN_SECONDS`, 5 minutes on a real site. The command starts the
  server with 75 seconds. The story sees that nothing counts down at
  first, that the last 60 seconds count down, and that the game then
  plays for the person and says so. It takes a minute and a half.
- `e2e:shelem-match` lets two people play a whole match of Shelem
  against each other, to the end, and start another. A match goes to
  1165 points. With the cards of the test server it has 9 hands and
  takes about five minutes.
- `e2e:spades-match` lets two people play a whole match of Spades
  against each other, to 500 points, and start another. With the cards
  of the test server it has 15 hands and takes about nine minutes. One
  of them would bid Blind Nil, but with these cards the table never
  offers it to that person. The short stories of `spades` have that bid.
- `e2e:voice` checks voice at the table with real sound: five people in
  real browsers with made-up microphones, the real server and the real
  voice service. It needs the voice service, so it is apart from `e2e`.
  Start that first, with Docker:

  ```sh
  docker compose -f apps/web/e2e/voice/compose.yml up -d
  ```

  Without it the check is skipped. It takes about three minutes. It
  measures the sound that arrives in each browser, and asks the voice
  service itself who may talk. It has: two people who hear each other
  after each tapped "Mic", the speaking marks, "Mic off", a person who
  watches and cannot send also with a changed page, a seat that is
  left, a guest, a page that is loaded again, a browser that refuses
  the microphone, the phone in Persian, and a voice service that stops
  and comes back. It uses the ports of `e2e`, so the two cannot run at
  the same time in one folder. If you set `API_E2E_PORT`, set it for
  the `docker compose` command too: the voice service must reach the
  server of the check. `docker compose -f apps/web/e2e/voice/compose.yml down`
  stops the voice service.

- `shots` saves a picture of every sample page in `apps/web/shots/`, at
  phone and desktop size, in English and in Persian. Use them to compare
  with the mockup. The pictures are not compared with anything and are not
  in git.

Both start the web app on port 5199 and the server on port 3199, beside
a dev server that may be open. Set `WEB_E2E_PORT` and `API_E2E_PORT` for
other ports.

The server of the checks starts with a fresh SQLite database each time,
in `apps/web/.e2e-data/`. `e2e/start-server.ts` makes the admin account
with the server's own command. The server keeps its mails as files in
that folder, and the checks read the links from them.

That server deals every game from one fixed value
(`TEST_DEAL_SEED=charbarg-e2e`), so the cards are the same in every run
and a story can count on them. Do not change the value: it would change
the cards of every story. See "Deals that repeat, for tests" in the
README of the server for what else must stay the same, and for the
command that shows the cards of a deal.

The checks are in `e2e/`.

## The gallery

`/gallery` shows every component of the design system in every state.
Use it to compare with the mockup in `design/tilework/index.html`.
The language button at its top switches between English and Persian.
`?lang=fa` or `?lang=en` in any address sets the language too.

The components are in `src/ui/`. Each one has its styles beside it, and
`src/styles/index.css` lists all style files in one fixed order.

## The phone preview

Some browsers cannot be made narrow, for example the one built into an
editor. For them, every page also has an address that starts with `/phone`:

- `/gallery` is the gallery in the whole window.
- `/phone/gallery` is the same page in a box of 390 by 844 px, with the
  real phone layout.

The page is not in a frame. It is in the same document, so the element
picker of the browser reaches every part of it.

How it works:

- The layout (phone or desktop) is a class on a wrapper: `is-phone` or
  `is-desktop`. `LayoutProvider` sets it from the window width, with one
  breakpoint at 900 px. Desktop styles are written as
  `:where(.is-desktop) .name { ... }`. Do not use `@media (min-width: ...)`.
- Sizes that follow the window use `var(--vw)`, `var(--vh)` and
  `var(--dvh)`: 1 % of the width and of the height. Do not use `vw`, `vh`
  or `dvh` directly.
- The preview forces the phone layout and points these three at its box.

The preview is a tool for review. It is not part of the design.

## The browser tab icon

The icon is the four-leaf mark of the site on a lapis tile. The files are
in `public/`: `favicon.svg`, a 32 px PNG for browsers that do not show SVG
icons, and a 180 px PNG for the home screen of a phone.

## Sounds

The game sounds are in `src/sound/`: `sounds.ts` plays them, and
`files/` holds 9 short MP3 files. They are parts of **Casino Audio
(1.1) by Kenney Vleugels**, <https://kenney.nl/assets/casino-audio>,
licence **Creative Commons Zero (CC0 1.0)**: free to use, also in a
commercial project, with no fee and no credit needed.
`src/sound/files/README.md` names the part of the pack each file is
cut from. "Your turn" has no file: the browser makes its two notes.

The files are part of the build (Vite puts them under `/assets/` with a
hash in the name), so the site serves them itself. A table fetches and
reads them when it opens (`sounds.prepare()` in `TableShell`), and the
page plays them with Web Audio from the first tap of a person on. The
page policy `default-src 'self'` allows that as it is.

The sounds belong to a table: `TableShell` turns them on when it opens
(`sounds.setOn`), if the person has "Game sounds" on, and off when it
is gone. While they are off no file is fetched and a tap makes no sound
output, so a person with the setting off, and a page with no table,
cost nothing.

The first tap of a person can be the tap that starts a game, so the
sounds must be ready at that tap. Three things in `sounds.ts` are there
for it, and each was a silent first deal before: the files are read
before the tap; a sound that is asked for while the sound output starts
is given to it and comes out when it runs (`STARTING_MS`); and the
sounds wake at the `click` of a tap, because Safari on an iPhone allows
sound from the click, not from the touch before it.

"Sounds and motion" in `design/tilework/DESIGN.md` says when a sound
plays and what moves. Two rules stand: no sound without a move that the
person sees at that moment, and one move makes one sound. That section
has a table of every sound. `src/screens/table/deal.ts` has the deal,
and `src/screens/table/motion.ts` the played card, the won trick, the
capture of Charbarg and the hook that plays the sounds of a picture.

A picture sounds once. The frame player numbers each picture it puts
on show (`news` of `HeldFrame` in `FramePlayer.ts`), and
`useFrameSounds` plays for a number once. Do not key a sound on the
picture object itself: a screen may copy the picture on every render,
and then the sound of the last card plays again and again.

## Fonts and table art

The fonts and the table art come from `design/tilework/src/`.

- `Vazirmatn-wght.woff2` is a plain copy. Its licence is in `Vazirmatn-OFL.txt`.
- `ROYALE-Semibold.caps.woff2` is a smaller copy of `ROYALE-Semibold.otf`.
  The site uses ROYALE only in capitals, so this file holds only capitals,
  digits and marks, and it is packed as WOFF2. This takes it from 175 KB
  to 19 KB. It was made with:

  ```sh
  pyftsubset ROYALE-Semibold.otf --unicodes="U+0020-005F,U+2019" \
    --layout-features=kern --flavor=woff2 \
    --output-file=ROYALE-Semibold.caps.woff2
  ```

- The six files in `src/assets/art/` are plain copies of the masks in
  `design/tilework/src/art/mask/`.
