# @charbarg/server

The server of Charbarg: accounts, the lobby and the live tables.
It is one Node process. It needs Node 24.7 or newer and no build step.

## Run it

From the root of the repo:

```sh
npm install
npm run cli -w @charbarg/server -- create-admin --email you@example.com --name "Your name"
npm run dev -w @charbarg/server
```

- `create-admin` makes the first account, the admin. It asks for a password.
  The site has one admin. Everyone else joins by invite.
- `dev` starts the server and starts it again when a file changes.
  `start` starts it once.
- The database is made and brought up to date at every start.

## Settings

All settings come from the environment. For development, put them in
`apps/server/.env` (the file is read if it is there, and git ignores it).

| Name                   | Default                         | What it is                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                 | `127.0.0.1`                     | The address to listen on. Use `0.0.0.0` in a container.                                                                                                                                                                                                              |
| `PORT`                 | `3000`                          | The port to listen on.                                                                                                                                                                                                                                               |
| `PUBLIC_URL`           | `http://localhost:3000`         | The address people type in the browser. Links in emails start with it. Requests from pages of any other origin are refused. With `https`, the login cookie is `Secure`.                                                                                              |
| `TRUST_PROXY`          | `false`                         | Whose `X-Forwarded-For` to believe. Behind one nginx, use `1`. Without a proxy, keep `false`.                                                                                                                                                                        |
| `DATABASE_URL`         | `sqlite:data/charbarg.db`       | `sqlite:<file>` or `postgres://user:password@host:5432/name`.                                                                                                                                                                                                        |
| `LOG_LEVEL`            | `info`                          | `silent`, `error`, `warn`, `info` or `debug`.                                                                                                                                                                                                                        |
| `MAIL_FROM`            | `Charbarg <charbarg@localhost>` | The sender of all mail.                                                                                                                                                                                                                                              |
| `RESEND_API_KEY`       |                                 | The key of a [Resend](https://resend.com) account. Mail goes through Resend if it is set.                                                                                                                                                                            |
| `SMTP_URL`             |                                 | `smtp://user:password@host:587`. Used if Resend is not set, or if Resend fails.                                                                                                                                                                                      |
| `MAIL_DEV`             | `false`                         | Set it to `true` to run an https site with no mailer. See "Mail in development".                                                                                                                                                                                     |
| `MAIL_DEV_DIR`         |                                 | See "Mail in development".                                                                                                                                                                                                                                           |
| `SESSION_DAYS`         | `30`                            | A login ends after this many days without use.                                                                                                                                                                                                                       |
| `INVITE_DAYS`          | `7`                             | How long a sign-up link works.                                                                                                                                                                                                                                       |
| `RESET_MINUTES`        | `60`                            | How long a password reset link works.                                                                                                                                                                                                                                |
| `TABLE_INVITE_HOURS`   | `24`                            | How long a guest link to a table works.                                                                                                                                                                                                                              |
| `BOT_DELAY_MS`         | `900`                           | How long a bot waits before it plays, in milliseconds.                                                                                                                                                                                                               |
| `SEAT_GRACE_SECONDS`   | `120`                           | How long a seat waits for a person who has no open connection. See "A player who is not there".                                                                                                                                                                      |
| `HEARTBEAT_SECONDS`    | `30`                            | How often the server asks every WebSocket if the other end is still there.                                                                                                                                                                                           |
| `MAX_SOCKETS`          | `1000`                          | How many WebSockets the server has open at most, for all people together. One more is refused.                                                                                                                                                                       |
| `NEXT_HAND_SECONDS`    | `4`                             | At a table of hands: the wait from the end of one hand to the start of the next.                                                                                                                                                                                     |
| `ACT_TOGETHER_SECONDS` | `30`                            | How long seats have that must act at the same time, at a table with no turn timer.                                                                                                                                                                                   |
| `IDLE_TURN_SECONDS`    | `300`                           | How long a person has for one turn at a table with no turn timer, while other people wait. Then the server plays for them.                                                                                                                                           |
| `RATE_LIMITS`          | `on`                            | `off` lifts the limits on tries of logins, links and mails. For a test server only: the server refuses to start with it on an https `PUBLIC_URL` or with `NODE_ENV=production`, and says in its log that the limits are off.                                         |
| `WEB_DIR`              |                                 | The folder with the built web app (`apps/web/dist` after `npm run build -w @charbarg/web`). With it, the server also sends the pages of the site, on the same address as the calls. Without it, it sends no pages: in development they come from Vite.               |
| `TEST_DEAL_SEED`       |                                 | For a test server only: every game is dealt from this value, the same every time. See "Deals that repeat, for tests". The server refuses to start with it on an https `PUBLIC_URL` or with `NODE_ENV=production`, and says in its log that the cards are not secret. |
| `VOICE_API_URL`        |                                 | Where the server reaches the voice service, such as `http://voice:7880`. With it, voice is on. Without it, the site runs without voice. See "Voice at the table".                                                                                                    |
| `VOICE_SECRET`         |                                 | The secret that the server and the voice service share. At least 32 characters. Needed when voice is on.                                                                                                                                                             |
| `VOICE_KEY`            | `charbarg`                      | The name of that secret in the settings of the voice service.                                                                                                                                                                                                        |
| `VOICE_URL`            | `PUBLIC_URL` as `ws` or `wss`   | Where a browser reaches the voice service. The default fits a site behind nginx. For development: `ws://127.0.0.1:7880`.                                                                                                                                             |

## Move from SQLite to PostgreSQL

1. Stop the server.
2. Make an empty PostgreSQL database.
3. Copy the data:

   ```sh
   npm run cli -w @charbarg/server -- copy-db --from sqlite:data/charbarg.db --to postgres://user:password@host:5432/charbarg
   ```

4. Set `DATABASE_URL` to the PostgreSQL address and start the server.

The copy refuses a target that already has data. It changes nothing in
the old database, so you can go back.

## Mail in development

With no `RESEND_API_KEY` and no `SMTP_URL`, the server sends no mail.
It says so in the log at start, and writes one line for each mail. Set
`MAIL_DEV_DIR=data/mail` and it also writes each mail to a file in that
folder, so you can open the link in it.

On the real site this would be a silent fault: invites and resets would
reach nobody. So when `PUBLIC_URL` starts with `https`, the server does
not start without a mailer. Set `MAIL_DEV=true` if you really want an
https site with no mail.

## Tests

```sh
npm test -w @charbarg/server
```

Each test gets its own empty SQLite database in a temporary folder.

To run the same tests against PostgreSQL, point `TEST_DATABASE_URL` to a
PostgreSQL server where the tests may create databases:

```sh
TEST_DATABASE_URL=postgres://user@localhost:5432/postgres npm test -w @charbarg/server
```

## Deals that repeat, for tests

A test in a browser sometimes needs certain cards: a dealer who shows
an ace, a hand to split, a Blind Nil that fails. On a real site every
game gets a fresh secret seed, so no test can count on its cards. A
test server can be started with `TEST_DEAL_SEED`:

```sh
TEST_DEAL_SEED=story-1 PUBLIC_URL=http://localhost:3000 npm start -w @charbarg/server
```

Then the seed of a game comes from three things only:

1. the value of `TEST_DEAL_SEED`,
2. the game (`hokm`, `twenty-one`, ...),
3. which game of its table it is: 1 for the first game that is started
   at the table, 2 for the next, and so on. A game that ended early
   counts too.

So the first game of every new table of one game gets the same seed. To
get the same cards again, a test must also keep the same:

- the variant and the settings of the table,
- the number of seats of the table, and at 21 and poker which seats
  play, with how many chips: the cards go round the seats that play,
- every action up to that moment, in the same order. The deck is fixed
  at the start, but who gets the next card depends on what was played.
  At 21 the shoe goes on from round to round, so a later round also
  depends on how many cards the rounds before took.

The mixes of the seats repeat too (`shuffleSeats`): the first mix at
every new table of one game gives the same order, then the second, and
so on. A restart of the server starts the count again.

The bots choose the same every time on such a server, as long as the
game goes the same way. After a restart of the server in a game they
may choose otherwise. The first button of a poker table comes from the
seed of its first hand, also on a real site.

To find a value with the cards a test needs, look at deals without a
server:

```sh
npm run cli -w @charbarg/server -- show-deal --seed story-1 --game spades
npm run cli -w @charbarg/server -- show-deal --seed story-1 --game twenty-one --players 0
npm run cli -w @charbarg/server -- show-deal --seed story-1 --game poker --variant holdem \
  --seats 4 --options '{"smallBlind":1,"bigBlind":2}'
```

It prints the state of the engine right after the start, with all
hidden cards. `--players` names the seats of the table that play (all
of them if left out), `--game-number` the game of the table (1 if left
out). Try `story-1`, `story-2`, ... until the cards fit, then start the
test server with that value.

At 21 the round starts before any card is dealt, so the command shows
the shoe: its first cards, in the order they are dealt. Each player
gets one card, by seat, then the dealer gets the card that shows; then
each player gets a second card, and the dealer the hidden one. With one
player the dealer's cards are the second and the fourth of the shoe.

The setting is a hole on purpose: anyone who knows the value knows all
the cards. So it is off by default, the server refuses to start with it
on an https `PUBLIC_URL`, and the log says "THE CARDS ARE NOT SECRET" at
the start.

## How logins are kept safe

- A password is stored as an Argon2id hash with its own salt.
- The login cookie holds a random secret. The database keeps only a hash
  of it. Scripts cannot read the cookie (`HttpOnly`), and other sites
  cannot use it (`SameSite=Lax`, plus a check of the `Origin` header).
- Wrong logins are counted, in 15 minutes: 10 tries for one account
  from one address, 30 tries from one address for all accounts, and 100
  tries for one account from all addresses. After that the server
  answers `rate_limited`. So a person who guesses is locked out at
  their own address, and cannot lock the owner out by knowing the email
  alone. A good login lifts the lock of its own address and starts the
  count of the account from zero. A password reset lifts every lock of
  the account.
- A wrong password and an unknown email get the same answer.

## Names

- A name is one line of plain text, 40 characters at the most. Line
  breaks and control characters are refused, and the marks that turn
  text around are taken out (`DisplayName` in the protocol).
- One name belongs to one person. A name that another member has, or a
  guest whose table is open, is refused with `name_taken`: at sign-up,
  when a guest comes in, and at a change of name. A refusal uses no
  link up.
- Names are compared by `nameKey` (`src/accounts/names.ts`): capital
  and small letters are the same; so are the forms of one character
  (wide letters, joined Arabic forms); the yeh and kaf of an Arabic
  keyboard (ي ى ك) are the Persian ones (ی ک); the three kinds of
  digits are the same; signs with no width (also the Persian joiner),
  Arabic vowel marks and the tatweel do not count; a run of spaces is
  one space. Other letters stay apart: ه and ة, ا and أ, e and é, and
  a Latin letter and the Cyrillic one that looks like it.
- A guest has a name only while the table of their invite is open.
  After that the name is free.
- Two people who had the same name before this rule keep it. Writing
  my own name another way (capitals, spaces) is not a new name and is
  not checked. Who takes another name cannot go back to the shared one.
- A new name shows everywhere at once. An open table keeps copies of
  the names it shows, and `Table.rename` changes all of them and tells
  everyone at the table and in the lobby: the seats, the host, a bot
  that stands in for the person, the players of the game in play (also
  in `game_seats`, for a restart), the score sheet with the people who
  left and the last hands, and the open sockets of the person, which
  name their chat lines to come and the people who watch. Chat lines
  that were sent keep the name they had, and so does the record of a
  game that is over.
- Who owes whom, the history and the stats read the name from the
  person each time, so they need nothing. Voice goes by the id.
- A guest may change their name like a member, by the same rule.
- The check and the write are one step in the database, so two people
  who ask for one name at the same moment do not both get it. The names
  are compared in the server, not by a column: the site has few people.

## The settings of a person

- Each person has settings for their own page (`Preferences` in the
  protocol): the switches `sounds` (on at the start) and `autoPlay`
  (off at the start), and the choice `handLayout`, how the cards in the
  hand lie: `big`, `fan` or `rows` (`rows` at the start).
  `Me.preferences` always holds every one of them.
- `updateMe` changes them, with the name and the language:
  `{ preferences: { handLayout: "fan" } }`. Only the settings that are
  named change. A value that does not fit (not `true` or `false` for a
  switch, not one of the three words for the layout), and a name that
  is not a setting, are refused with `bad_request`.
- They are only for the page of the person. The server does not act on
  them, and no other person sees them, not the admin either.
- They are kept with the person (`users.preferences`), so they are the
  same on every device and in the next game. A guest has them too. A
  guest who is invited again, or who becomes a member, keeps them.
- Only what a person chose is stored, as JSON. A setting that was never
  set has its starting value (`DEFAULT_PREFERENCES`). So a new setting
  needs no step in the database: add it to `Preferences` and to
  `DEFAULT_PREFERENCES`.

## How links in emails are kept safe

- A sign-up link and a reset link hold a random secret of 256 bits. The
  database keeps only a hash of it.
- A link works once. A sign-up link works for 7 days and a reset link for
  60 minutes. A newer reset link makes the older ones useless.
- Tries of links are counted: 20 per address in 10 minutes.
- A page can check a sign-up link or a reset link before it shows the
  form. The check does not use the link up and counts as a try. A link
  that is unknown, used or too old gets one and the same answer.
- Asking for a reset gives the same answer for every email, and as fast:
  the server looks the account up and sends the mail after the reply.
  One account gets at most 3 reset mails an hour, one address may ask 10
  times an hour.
- A new password logs the account out on every device.
- A person can sign out everywhere else (`endOtherLogins`): every
  other login of the account ends and its sockets close; this login
  stays. `getOtherLogins` tells how many other logins there are. It is
  a count only: the server keeps nothing about a device.
- A person who is logged in changes their password with
  `changePassword`. It takes the password they have now: a login alone
  is not enough. A wrong one answers `wrong_password`, and after 10
  tries in 15 minutes the call is refused for the account, also with
  the right password, so it cannot be used to guess. After a change
  this login stays, every other login of the account ends with its
  sockets, and reset links sent before stop working. A guest has no
  password and is refused.
- A login that ends takes its open sockets with it: a log out closes
  the sockets of that device, a new password closes every socket of the
  account, and a guest who is logged out loses theirs. The close code is
  4401, the same as for a socket with no login.
- Members can invite up to the limit the admin sets (2 at the start).
  An invite that ran out or was taken back does not count.
  What counts: the invites that wait, and the members who joined from
  one. The members are counted from `users.invited_by`, which is also
  where the admin reads who invited whom. So that stays known when the
  invite itself is deleted.
- Each member can have a number of their own. The admin sets it with
  `updateMember` (`inviteLimit`), up or down, at any time. `null` takes
  it away again, and the number of the site holds for that member. 0
  means that the member cannot invite to the site. There is no other
  switch. The admin has no limit and cannot be given a number.
- A number below what the member used takes nothing back. Their
  invites wait as before and the people who joined stay. They have
  none left, so they cannot send more.
- A change of the number of the site moves only the members with no
  number of their own.
- The member reads their invites in `listInvites` (`allowance`), the
  admin reads the same for everyone in `listMembers`: the number that
  holds (`limit`), the own number (`own`), what is used and what is
  left.
- The admin can renew the invites of a member (`renewMemberInvites`):
  the count of what they used starts again from zero, from that moment.
  Nothing else changes. The people they invited stay members, an invite
  that waits still works, and all of them stay in the list of the
  member. The number of the member stays as it is. `renewedAt` tells
  when it was last done.
- A renew begins a new round of invites for the member
  (`users.invite_round`). An invite keeps the round it was sent in, and
  a member keeps the round of the invite they joined from
  (`users.invited_in_round`). Only the round a member is in counts. So
  the count is exact, and it stays right when old invites are deleted.
  Everything from before this rule is round 0.
- A guest invite to a table has no number. It is not counted.
- The server writes one line to its log for each change of a number
  and for each renew: the id of the admin, the id of the member, and
  what changed. No name and no address.

## The invites I sent

- `listInvites` gives one short list: my invites to the site and my
  guest invites to tables, newest first, 20 at the most
  (`INVITES_LIST_LENGTH`). With it come the number of all of them
  (`total`), the number of each kind (`counts`), and what counts
  against my limit (`limit`, `used`).
- Each invite says what became of it: `waiting`, `joined`, `played`,
  `expired` (the link ran out, or its table closed first) or `revoked`.
  `played` is read from the record of the games: the person had a seat
  in a game (`game_seats`). For an invite to the site that is any game,
  for a guest a game at the table of the invite.
- An invite of a member to a table is not in the list. It is a note to
  a person who is on the site already.
- Invites are not kept for ever. An invite that ended leaves the list
  30 days after it ended (`INVITE_KEPT_DAYS`): after the person joined,
  after it was taken back, after its link ran out. A waiting invite
  goes the same way once it has run out.
- Its row is deleted then. Nothing else needs it. An invite of a member
  to a private table is what lets them see the table, so its row stays
  while the table is open and goes 30 days after the table closed.
- No job outside the server is needed. The server deletes old invites
  when it starts, once a day by a timer, and at most once a day when
  someone sends an invite or reads their list. The list hides an old
  invite by itself, also before its row is gone.

## Table invites and guests

- The host of a table and the people who sit at it can invite by email.
  One person can send 30 invite mails an hour, site invites and table
  invites together.
- A member gets a link to the table. For a private table the invite is
  also what lets the member see it. Other members get the same answer as
  for a table that does not exist.
- A person with no account gets a guest link. It holds a random secret
  of 256 bits, and the database keeps only a hash of it. It works once
  and for 24 hours. Tries of links are counted like the other links.
- A member can also choose other members from a list
  (`listTablePeople`, `inviteMembers`). The list has every member and
  the admin by name, never an address, and no guest. It says who is on
  the site now: a person with an open socket, to the lobby or to a
  table. Only a person who may invite at the table can read it.
- A chosen member who is on the site gets a note on every open socket
  (`invited`), and no mail. One who is not gets the mail of a table
  invite. A mail that cannot be sent does not undo the invite.
- A table shows as "you are invited" to an invited member
  (`you.invited`: who invited, and when), until the member sits down at
  it or the table closes. This holds for an invite by email too. It is
  kept in `table_invites` (`used_at` is the moment the member sat
  down), so it stays after a restart.
- A member can be invited to the same table again after 10 minutes
  (`MEMBER_INVITE_AGAIN_SECONDS`), whoever invites. One call names at
  most 20 members (`MEMBER_INVITES_PER_CALL`). Every chosen member
  counts as one of the 30 invites of an hour, with or without a mail. A
  call that names more than are left is refused as a whole.
- The guest page may look at the link first. It gets the invited address
  and the table as a guest will see it (names, stake, voice, seats), with
  no email address of anyone else. Looking does not use the link up.
- A guest has no password and no login email, so there is no way in but
  the link. A guest can use only the table of the invite. Every other
  table answers "not found", and a guest cannot open a table or invite
  anyone.
- A guest stays tied to the address the invite was sent to. The same
  address invited again is the same guest, with a new name and a new
  table. If that person later joins the site with that address, the
  guest becomes the member and keeps the same id, so what was recorded
  for the guest belongs to the member.
- When a table closes, its guests are logged out and unused guest links
  stop working.
- A guest can ask the host of their table for an invite
  (`askHostForInvite`, no body). The host gets one mail in their
  language, with the name and the address of the guest and a link to
  the lobby with the invite form open and that address filled in
  (`inviteFormPath`: `/?invite=<address>`). Nobody else is told, and
  the answer says only if a mail went out (`sent`).
- A host who has no invites to the site left, or whose number is 0,
  gets the mail too: a guest invite to a table has no number, so they
  can still invite the guest to a table. The mail then says that, and
  that the admin can give them more invites. The guest gets the same
  answer either way and learns nothing about the host.
- A guest is known by the login cookie. When the table closes and the
  guest is logged out, the server notes the hash of that cookie for 24
  hours (`guest_goodbyes`). Such a cookie is no login: it opens nothing
  but this one call, so the page that says goodbye can still ask. The
  server does not tell the browser to drop it until the note is gone.
- A guest can ask the same host once in 24 hours (`invite_asks`). A
  second ask sends no mail and answers `sent: false`. One address may
  call 10 times an hour, and one host gets 10 of these mails an hour at
  the most. An ask whose mail could not be sent does not count. Old
  notes and old asks are deleted when the next one is written.

## Games at a table

- The server hosts Hokm, Shelem, Spades, Charbarg and poker, each with
  its own bot, and 21. A game is added in `src/tables/registry.ts`; the table
  host needs nothing else.
- The settings of a table are the settings of its game (Shelem: strict
  mode, triple penalty). The game refuses settings it does not know.
- A table has as many seats as its game has. Where the game has a
  range (Charbarg: 2 to 4), the host chooses the number when opening
  the table.
- The host starts the game. If bots are allowed, they fill the empty
  seats. A match needs every seat of the table taken, by a person or a
  bot.
- A person takes the first free seat, or the free seat they ask for
  (`sitDown` with `seat`). A person who sits cannot move themselves:
  they get up and sit down again.
- Before a match the host can arrange the seats: make two seats change
  places, or move a person to a free seat (`swapSeats`), and mix all
  seats at random (`shuffleSeats`). Only the host can, also when the
  host has got up. Everyone at the table and in the lobby gets the new
  seats at once.
- The people who sit across from each other play together: Hokm,
  Shelem, Spades, and Charbarg with 4 seats (`tableSides` in the
  protocol package). What counts is the seats at the start of the
  match: for the result, the stake, the history and the stats. While a
  match is in play the seats are fixed. After it they can be arranged
  again.
- At a table of a match no bot sits before the start: the bots take
  the seats that are free then, and leave when the match is over. So
  the host places a bot by leaving its seat free.
- A person who is away is moved like everyone else. The time their
  seat is kept for them goes on.
- The mix uses the secure random source of the system. Every order of
  the seats has the same chance. The order as it is now is drawn again,
  so a mix always changes something. The first Hakem of Hokm is found
  after that, when the match starts.
- A table of hands (21, poker) has no such calls: people come and go
  there as they like, and the host seats the bots.
- The server keeps the whole state of a game, with all hidden cards, and
  saves it after every step. So a game goes on after a restart. The
  clocks start anew then.
- A browser gets only the view of its own seat. A person who watches
  gets the spectator view. The seed of a game never leaves the server.
- People play, chat and react through the WebSocket of the table
  (`/api/tables/:tableId/ws`). It uses the login cookie, and it refuses
  pages of other sites like every other call. A person who is not
  seated watches: they read the chat and cannot write.
- The lobby has its own WebSocket (`/api/lobby/ws`). The server sends
  each person their list of tables when it opens and after every
  change. A person gets only the tables they may see. The client sends
  nothing on it.
- A socket may send 40 messages in ten seconds, a person 8 chat lines or
  reactions in ten seconds. The chat lives in memory: the last 50 lines,
  until the server stops.
- After a trick and after a hand (Hokm, Shelem, Spades), and after a
  capture, a sur and the count (Charbarg), the server waits a moment
  before the next turn counts, so people can see what happened. All
  these waits are in `src/timing.ts`.
- The server waits as long as the page shows. A trick that was won
  stays on the cloth for 1.6 seconds, and the result of a hand for 4
  seconds after that (`TRICK_GAME`, `trickGameMs`): a step in which a
  hand ends waits for both, 5.6 seconds, because the last trick of a
  hand is a trick too. In Charbarg the last card of a hand is held
  before the count of 5 seconds (`CHARBARG_HAND_END`): for 0.9 seconds
  if it took nothing, and as every capture or sur if it took cards.
  These numbers are in the protocol package, for both sides. The step
  that ends a match has no next turn, and so no wait.
- A scene that the page plays step by step holds the turn timer for as
  long as it takes: the search for the first Hakem of a Hokm match
  (`HAKEM_SEARCH`, `hakemSearchMs`), the moment in Shelem when the
  three seats after the dealer all passed and the cards are dealt again
  (`SHELEM_ALL_PASSED`, `shelemAllPassedMs`), the trump of Hokm and of
  Shelem that is shown when it is chosen, by a person or by a bot
  (`TRUMP_SCENE`, `trumpSceneMs`), and the count that the page shows
  after a "per shodam" in Charbarg that left the best sides level
  (`CHARBARG_PER_SHODAM_LEVEL_MS`, on top of the wait of that play).
  These numbers are in the protocol package, so the page and the server
  use the same. A bot waits as long as a person before it plays. With
  a turn timer, the message of each step says when the time of the seat
  that must act is up.
- The deal is such a scene too, in Hokm, Shelem, Spades and Charbarg
  (`DEAL`, `dealRounds`, `dealMs`). The page shows the cards go out
  from the dealer in packets, round by round: in one round every seat
  gets one packet. A deal takes 0.3 seconds for each round and 0.3
  seconds at the end, so 1.2 seconds for a whole pack in three rounds.
  A step with a deal has a `dealt` event for every `count` cards that
  each seat got: Hokm 5 at the start of a hand, then 4 and 4 with the
  trump; Shelem 12 (as 4, 4, 4), also when the cards are dealt again;
  Spades 13 (as 5, 4, 4); Charbarg 4, at the start of a hand and each
  time the hands are empty. The deal is the last thing its step shows:
  its time comes on top of the other waits of the step, such as the
  scene of the trump or the end of a hand. A person who opens the table
  in the middle of a deal gets the picture with no events, and the same
  end of the turn. Poker and 21 have no such wait.
- A turn has one clock, from its start. A person who leaves the seat to
  a bot and takes it back gets the time that is left of the turn, not a
  new turn, also when a bot had the seat when the turn began. If the
  time is up when they sit down, the game plays for them at once. So a
  turn takes at most its own time and the short wait of the bot.
- When the server acts for a person whose time ran out, the message of
  that step says so (`timedOut`, the game seats), so a page can tell
  the person truthfully. A step that the server plays for a player who
  left is not a timeout (`left` in `players` says why), and a step of a
  bot is not either.
- A finished game stays in the database as the record: who sat where,
  the stake and the result. A seat keeps the person who started in it.
  If that person left for good, the seat says when, and who played on:
  a bot, or nobody.

Code outside the tables can hear every change of a table with
`lobby.onTableChanged(listener)`: a new table, who sits, who watches, a
bot that takes over, a game that starts or ends, and the table closing.
The listener is called after the change, so the table shows the new
state. A listener that fails is written to the log and breaks nothing.

## Games of hands

Some games are one hand at a time, like 21 and poker. A table of such a
game goes on from hand to hand.

- The host starts the first hand. After a hand, the next one starts by
  itself after `NEXT_HAND_SECONDS`, with the people who are seated then.
  The table tells when (`nextHandAt`), so a page can count down. A poker
  hand that ended with a showdown is shown for longer first, and longer
  again for each board card that was turned at the very end
  (`POKER_HAND_END` in the protocol package).
  If too few are left, the table waits until someone starts again.
- A person may sit down while a hand is in play. They watch that hand
  and play from the next one.
- What a hand leaves for the next one and must stay hidden, such as a
  shoe of cards, is kept with the table on the server. It is never sent
  to a browser.
- Chips stay with the seat from hand to hand, for everyone to see. A
  person who sits down gets the buy-in of the table. A person with no
  chips left gets no cards. They keep the seat and may buy in again.
  A bot with no chips left gives up its seat.
- The table keeps a score sheet: for each person who played, also those
  who left, how many times they bought in, for how much, their chips or
  what they left with, and if they are up or down. All the bots are one
  line. Under it are the last ten hands. A person who comes back gets
  the whole sheet with the table.
- A person who leaves in a hand gets their chips when that hand is
  over. Until then they cannot sit down again at this table. If the
  table closes in a hand, that hand does not count: everyone has the
  chips they had before it.
- A person who leaves in a hand: the seat is free at once, and the
  server plays the default action for it until the hand is over.
  Another person may take the seat at once and plays from the next
  hand. So the message of a game says who each of its seats belongs to
  (`players`), and if that player has left. A page shows the cards of a
  hand under that name, not under the name at the seat of the table.
- Bots do not sit down by themselves at such a table. If the table
  allows bots, the host puts a bot on an empty seat and takes it off
  again. An empty seat can stay empty. A bot gives up its seat to a
  person who sits down when no other seat is free. If that bot is in
  the hand in play, the server plays the default action for it until
  the hand is over.
- When several seats must act at the same time, each has
  `ACT_TOGETHER_SECONDS`, also at a table with no turn timer. Then the
  server plays the default action for the ones who did not act. So one
  person who walked away does not hold up the others.
- A table with no turn timer still ends a turn that takes very long:
  after `IDLE_TURN_SECONDS` (5 minutes) the server plays the default
  action for that seat, and the step says so (`timedOut`), as with a
  turn timer. Without this, a person who never plays could hold a match
  for ever, and the others could only leave it. The site tells the page
  this time (`idleTurnSeconds`), and each turn has its `deadline`.
  In a match this holds for every person. In a hand of 21 or poker it
  holds when another person plays the hand: a person alone, or with
  bots only, has all the time they want.
- An action says which step of the game it answers. An answer to an
  old step is refused as late. But when several seats act at the same
  time, the others move the game on while a person thinks: the action
  of that person still counts, as long as their own turn is the same.
- The waits for people are in one place: `src/timing.ts`.

21 (`src/tables/twenty-one.ts`): a table has 5 seats, and one person is
enough to play. Each person plays against the dealer with play chips:
1000 to start, and 1000 again when they run out, which the sheet counts
as one more buy-in. There is no stake and there are no bots. The shoe
of cards goes from round to round on the server and is never sent.

Poker (`src/tables/poker.ts`): Hold'em and Omaha with 2 to 9 seats,
Five-Card Draw with 2 to 6. The host sets the blinds (`smallBlind` and
`bigBlind` in the settings of the table) and the buy-in (the stake of
the table).

- One chip is one whole unit of the site currency: one euro, one yen.
  `pokerChipValue` is the one place that says so. So a buy-in of 100
  euros (a stake of 10000, in cents) gives 100 chips, and blinds of 1
  and 2 are one and two euros. The worth of a chip is fixed when the
  table is opened and kept with the table (`tables.chip_value`, in the
  smallest unit): if the admin changes the currency later, an open
  table goes on as it was.
- A person buys in on sitting down, and again when they have no chips
  left. The buy-in must be a whole number of chips and at least the big
  blind. With a buy-in of 0 the table plays for nothing: everyone gets
  100 big blinds of play chips, worth 0.
- One buy-in is 1 000 000 000 chips at the most (`POKER_MAX_BUY_IN`),
  with money and with play chips. So the big blind of a table with play
  chips is 10 000 000 at the most. A seat can hold a thousand times
  that and no more, and a table that could fill a seat is refused when
  it is opened.
- A table of hands that cannot start its next hand does not stay "in
  play" with no hand. It goes back to waiting, as when too few players
  have chips, and says why where the seats do not show it (`stopped` in
  the info of the table): `stack_limit` when a seat holds more chips
  than a hand can take (nobody can start until those players have left
  with their chips), and `failed` when the start broke for a fault of
  the server (the host can start again).
- The table tells what a chip is worth (`chipValue`), so a page can show
  the chips of the sheet as money.
- Money stays in the smallest unit everywhere: the stake of the table,
  and `bought_in` and `left_with` in `poker_visits`. The chips of the
  seats and of the sheet are chips.
- The server gives each hand its setup: the seats with chips get cards,
  the button moves to the next of them, and a player who was not in the
  hand before posts a big blind.
- Each stay of a person is written to `poker_visits` exactly once, when
  it ends: how many times they bought in, for how much, and what they
  left with, in money. A stay ends when the person leaves, when their
  seat is freed because they were gone too long, or when the table
  closes. A person who leaves in a hand gets the row when that hand is
  over. When the server stops, nothing is written: the people still sit
  there, with their chips, when it starts again.

## Voice at the table

The sound does not go through this server. It goes through a voice
service that runs beside it: [LiveKit](https://livekit.io), an open
media server. This server only decides who is in the voice of a table
and who may talk. The code is in `src/voice/`.

- The rule (`voiceRight`): a person who sits at the table talks and
  listens. A person who has the table open and does not sit there only
  listens. Nobody else is in the voice of the table. A guest is a person
  like any other.
- A page asks for a way in (`POST /api/tables/:tableId/voice`). It gets
  the address of the voice service and a token that works for one
  minute. The token only lets the person come into the room of this
  table and listen. It never holds the right to talk.
- The right to talk is given by this server, in the room, to a person
  who is in it and has a seat. The voice service tells this server when
  someone comes into a room (`POST /api/voice/events`, signed with the
  shared secret). Then, and after every change of the table, the server
  compares the people in the room with the table: it gives or takes the
  right to talk, and it puts out a person who has no place there. So a
  page that was changed by hand gains nothing, and neither does a token
  from before a person left the seat.
- When the right to talk is taken away, the voice service stops the
  sound of that person at once. When the table closes, the room is
  closed and everyone in it is put out.
- A call to the voice service that fails is tried again a few times.
  At the start, the server looks at the rooms that are left from before
  and sets them right.
- With no `VOICE_API_URL` the site runs without voice, and says so
  (`voice` in the site info), so the pages can hide the choice. A new
  table then never has voice, whatever the form asked for. A table from
  the time when the site had voice keeps its setting, does not show it,
  and the call answers `unavailable`, with the reason `off`. If the voice service does not answer, the reason is
  `down`. The rest of the site does not need the voice service.
- No package was added for this. A token is a few lines with
  `node:crypto` (`src/voice/jwt.ts`), and the calls to the voice service
  are plain `fetch` (`src/voice/livekit.ts`).

To try it on a developer machine, start the voice service of the
browser checks in Docker, and point the server to it. `API_E2E_PORT` is
the port of your server: the voice service tells it who came in.

```sh
API_E2E_PORT=3000 docker compose -f apps/web/e2e/voice/compose.yml up -d
```

Then put these three lines in `apps/server/.env` and start the server
again. The secret is the one in that compose file. It is for
development only.

```sh
VOICE_API_URL=http://127.0.0.1:7880
VOICE_URL=ws://127.0.0.1:7880
VOICE_SECRET=a-secret-for-the-voice-check-only-0123456789
```

On Linux the voice service reaches the server only if the server
listens on all addresses: add `HOST=0.0.0.0`. To hear yourself, open a
table with voice in two browser windows with two accounts, for example
a normal window and a private one. Use headphones, or the two windows
howl at each other.

## A player who is not there

- A person who gave up a seat can read that later, at the table
  (`you.left`): when, why (`left` by hand, or `away` for too long), and
  the game that was in play then. So a page can say why a bot plays for
  them, or that their match ended while they were away, and ask how
  that game ended. It is told to that person alone, it is kept over a
  restart, and it is gone when they sit down again.
- The site info tells the wait (`seatGraceSeconds`), for a page that
  lost its own connection and counts down by itself.
- The table tells until when the seat of a person who is away is kept
  (`keptUntil` at the seat), so a page can count down. The time is set
  when the last connection of the person closes and taken back when
  they return.
- A seated person is "there" while they have an open socket to the
  table. While the table waits for players, having the lobby open counts
  too, so a host can look for friends in the lobby.
- A person who is not there for `SEAT_GRACE_SECONDS` has left for good.
  That is the same as leaving by hand: the seat is free; in a game a bot
  takes over if bots are allowed, and the person can take the seat back;
  without bots a match ends. When no person is left, the table closes.
- One case is different: the last person leaves a match in which a bot
  plays for another person who left before. That match still counts
  for that person, so the last one cannot make it count for nobody by
  leaving. A bot stands in for the last person too, the bots play the
  match to its end, the result is recorded for the people the seats
  belong to, and then the table closes. While nobody is seated and
  nobody watches, the bots play with no waits. Until the end the table
  stays open: each of the people sees that a bot plays for them
  (`you.left`) and can take the seat back. A match where every other
  seat belonged to a bot from the start still closes at once, with no
  result.
- A person who comes back in time keeps the seat and the game.
- While the seat waits, the game does not pause. At a table with a turn
  timer the server plays the default action when the time of that seat
  is up.
- After a restart of the server nobody has a connection. Everyone gets
  the full time to come back.
- A browser can vanish without closing its socket. The server asks every
  socket every `HEARTBEAT_SECONDS` if the other end is there, and closes
  one that has not answered by the next time.
- One person has at most 3 open sockets to one table and 5 to the lobby
  (`SOCKETS_PER_PERSON` in the protocol): tabs and devices. One more
  takes the place of the oldest, which is closed with the code 4409
  (`replaced`). A page that gets this code must not connect again by
  itself: it would close another page of the same person. It can say
  that the table is open in another tab.
- The server has at most `MAX_SOCKETS` sockets open, for all people
  together. One more is closed at once with the code 1013, "try again
  later".
- A socket whose page does not read what it is sent is cut when more
  than 1 MB waits for it. A page that is only slow connects again.
- A change at a table costs the same work for each socket that hears of
  it. The picture of the table is made once for all of them.

## Who owes whom, history and stats

No real money moves on the site. It only keeps records. All amounts are
in the one currency of the site. If the admin changes the currency, old
amounts stay as they are.

**How a game gets into the records**

- When a game is over, the table host writes its end to `games` and
  `game_seats`. That is the truth about the game.
- Before anything is read from the records, the server counts every
  ended game that it has not counted yet. So a game is not lost if the
  server stops right after it ends.
- A game is counted once. Its row in `game_records` is the mark, and
  the check for it and the writes are one check-then-write step.
- A game whose rows make no sense is skipped and named in the log. It
  is tried again after the next start.
- A poker table gets into the records the same way, once, when it is
  closed. See "Poker" below.

**The rules for money.** They are in `src/records/rules.ts`, one
function per rule.

- Hokm, Shelem, Spades and Charbarg have a stake: one amount per player
  per match. Each loser owes it to one winner.
- Two teams of two settle in fixed pairs: seats 0 and 1, and seats 2
  and 3. With one winner (two players, or three players each alone),
  every loser owes the winner.
- When a bot took over for a person who left, the result still counts
  for that person. A bot that held a seat from the start owes nothing
  and is owed nothing.
- A player who leaves a match at a table with no bots ends the match.
  They owe the stake to each player of the other side. Their partner
  owes nothing.
- A match that ends because the table closed adds nothing.
- 21 is for fun. It never adds anything.
- One hand of poker adds nothing. A poker table is settled as a whole
  when it closes: see "Poker" below.

**Poker.** A poker table is settled once, when it closes. A table
closes when its last person leaves. Until then it adds nothing, however
long it is open and whoever left it.

- The table host writes one row to `poker_visits` for each stay of a
  person. The last stays are written in the same change that closes the
  table. So a closed table has all its stays.
- The money of a person is what they left with minus what they bought
  in for, over all their stays at that table together. Members and
  guests count. Bots have no stays.
- A table with play chips adds nothing.
- Bots are outside the count. If bots won or lost, the gains and the
  losses of the people do not add up to zero. Then only what people
  lost to people is settled. The amount that moves is the smaller of
  all gains and all losses of the people. Each winner gets a share of
  it by the size of their gain, and each loser pays a share by the size
  of their loss. So when the bots won, the losers pay less than they
  lost. When the bots lost, the winners get less than they won.
- Shares are whole units. Each share is rounded down first. The units
  that are left go one each to the people who lost the most by the
  rounding, the larger amount first, then the smaller id. Nobody gets
  more than they won or pays more than they lost.
- That becomes the fewest payments. The people are split into as many
  groups as there can be that are even by themselves. In a group, the
  one who pays the most pays the one who gets the most, and so on. With
  more than 16 people it is one group.
- Each payment is one line in `account_lines` of the kind `table`. It
  belongs to the table, not to one hand, and has the time the table
  closed.
- A table is settled once. Its row in `table_records` is the mark, as
  `game_records` is for a game. The server looks for closed poker
  tables with no mark before every read. So a table that closed just
  before the server stopped is settled at the first read after the
  start. A poker table that closed before the server had this rule is
  settled then too.
- `getTableAccounts` gives the slip of a closed poker table: what each
  person won or lost, what they get or pay, and who owes whom.

**Accounts**

- What one person owes another is the sum of the lines between them in
  `account_lines`: a line per game, a line per poker table, and a line
  per payment. A line is never changed and never removed.
- Only the person who is owed can mark a debt as paid. A part is fine,
  and the rest stays open. More than is owed is refused
  (`more_than_owed`). Marking as paid only adds a line.
- A person sees their own accounts. A member also sees who owes whom
  among the others. A guest sees only their own accounts, and the slip
  of a game or of a poker table only if they played in it.
- A guest is shown by name, with a mark that they are a guest. The
  email address is not sent.

**History, stats and the leaderboard**

- What counts as one played game:
  - A match that was played to its end.
  - A match that a player left: the one who left lost, the other side
    won, the partner neither won nor lost.
  - One stay at a poker table. It is won if the person left with more
    than they bought in for. One hand of poker is not counted.
  - A round of 21 in which chips were won or lost. A round with nothing
    won or lost is not counted: the result cannot tell a push from a
    round that the person sat out.
  - Not counted: a match that ended because the table closed.
- The history lists matches and poker stays, newest first, 20 at a
  time. Rounds of 21 are in the stats only.
- Poker money in the stats and in the history is a person's own gain or
  loss: what they left with minus what they bought in for. It is there
  as soon as a stay is over. The accounts say what people owe each
  other, and only once the table is closed. The two are the same when
  no bot played. They differ when bots won or lost: a person who won
  1000, 400 of it from bots, has 1000 in the stats and is owed 600. A
  share can also be one unit off by the rounding.
- The leaderboard is for members. Guests are not on it. It has all
  games with a stake, so not 21. It is sorted by wins, then by the share
  of wins, then by money. It gives the first ten and the row of the
  person who asks.
- A guest who signs up later with the address of the guest invite keeps
  the same id. So their accounts, history and stats stay theirs, and
  they are on the leaderboard from then on.
