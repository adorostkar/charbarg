# Charbarg design reference (Tilework)

This is the decided design of the site. It is for the developers who build the real app.
The mockup in this folder is the picture of it. This file states the rules behind the picture.
Where this file and the mockup differ, ask. Do not guess.

## Files in this folder

| File | What it is |
|---|---|
| `index.html` | The mockup. One file, no network. Open it with a double-click. |
| `phone-preview.html` | The same mockup in a 390 px wide box, for a look at the phone layout in a wide window. |
| `src/index.src.html` | The source of both files: all CSS, SVG and script. Read this for exact values. |
| `src/build.mjs` | Builds both HTML files. Run `node design/tilework/src/build.mjs`. |
| `src/make-art.py` | Makes the table-art masks. Run `python3 design/tilework/src/make-art.py 720`. Needs macOS `sips` and `cwebp`. |
| `src/fonts/` | ROYALE Semibold, Vazirmatn (variable weight) and the Vazirmatn licence. |
| `src/art/` | The six table-art originals (PNG) and `mask/` with the light versions (WebP). |
| `screenshots/` | Lobby and Hokm table on desktop and phone, and the table in Persian. |

The mockup has three screens: the lobby, the Hokm table and the stats screen.
Only the Hokm table is designed. The tables of the other games are not designed yet.

## Colours

| Name in the CSS | Value | Used for |
|---|---|---|
| `--lajvard` (lapis) | `#172b5c` | Top bars, sheet headers, text, dark buttons, a chosen option, emblems. |
| `--lajvard-d` | `#101f45` | The star strip under the top bar, reaction buttons, toast, card outline. |
| `--firuze` (turquoise) | `#0e6769` | The cloth, the "Your table" banner, Mic on, good money numbers, game labels. |
| `--firuze-d` | `#0a5557` | Edge of the Mic on button, the tint over cards you cannot play. |
| `--firuze-l` | `#4fb3aa` | A seat pip taken by a bot. |
| `--zaferan` (saffron) | `#e0a11f` | The main action button, the Hakem, thin gold lines, the current page, my own row. |
| `--zaferan-d` | `#8f620a` | Edge of the main button, "Waiting for 2 more". |
| `--gach` (ivory) | `#f6efdf` | The page. Also text and marks on the cloth and on lapis. |
| `--card` | `#fcf8ee` | The face of a light button, a quiet panel, a playing card. |
| `--khat` | `#cfc2a3` | Hairline around panels and light buttons, line under a table head. |
| `--hair` | `rgba(207,194,163,.6)` | The lighter line between rows inside a panel. |
| `--lak` (red) | `#b23a2b` | Hearts and diamonds, money lost, a muted player, a form error. |
| `--ink` | `#172b5c` | Main text. |
| `--ink-2` | `#56607c` | Secondary text and small labels. |

Other fixed values:

- Text box background `#fffdf6`. Flat note tint `#f1e9d5`.
- Buttons on a lapis bar have the edge `#8a93ad`. It turns saffron on hover.
- The backdrop behind a sheet or the phone panel is `rgba(16,31,69,.6)`.
- My own row and the current hand are marked with `rgba(224,161,31,.2)` and a 3 px saffron bar at the start of the row.
- Hover fills: light button `#fff`, dark button `#213a78`, main button `#eeb53a`, Mic on `#11797b`.

Use saffron with care. It means: the main action, the Hakem, or "this is you / this is now".

## Fonts

- **Vazirmatn** is the font for almost everything, in English and in Persian. It is free (SIL OFL 1.1). The base size is 15 px with line height 1.5. In Persian the line height is 1.75.
- **ROYALE** (Semibold) is only for the site name and for section headings. Examples: CHARBARG, TABLES, WHO OWES WHOM, LEADERBOARD, SCORE SHEET, the title of a sheet.

The ROYALE rule:

- Always in capitals, with `letter-spacing: .04em`.
- Ligatures and alternates are off: `font-variant-ligatures: none` and `"liga" 0, "clig" 0, "dlig" 0, "calt" 0, "salt" 0`.
- Never for digits. Its 1 looks like an I.
- Never for small letters. Every small letter has an ornament.
- Never for text people read fast or act on: table names, player names, buttons, labels, tabs, numbers.
- Sizes in the mockup: 19 to 24 px.

ROYALE has no Persian letters. In Persian, headings use Vazirmatn at weight 700, with no letter spacing.

Small labels (such as GAME, TABLE NAME) are Vazirmatn 11.5 px, weight 700, capitals, `letter-spacing: .08em`. In Persian they are 12.5 px with no letter spacing.

## Buttons and panels: one style

The style is cut corners and flat. There are no soft shadows and no rounded buttons or panels.

**Buttons**

- Every button has all four corners cut by 7 px. This is a `clip-path` polygon.
- A button has two layers with the same shape: an edge and a face. The edge is 1.5 px wide (2 px on reaction buttons).
- Kinds of buttons:
  - Main action: saffron face, dark saffron edge, dark lapis text. One per view.
  - Dark: lapis face, ivory text. For "Sit down", "New table", "Send".
  - Light: ivory face, lapis edge. For "Watch", "Cancel".
  - Quiet: page-colour face, hairline edge, grey text. For "Chat" under the cloth.
  - On a lapis bar: lapis face, grey-blue edge, ivory text.
  - Reaction: dark lapis face, saffron edge, saffron text, weight 800, capitals.
- A chosen option (filter chip, form choice, game tile) is a solid lapis fill with ivory text. The others have an ivory face and a hairline edge.
- A pressed button moves down 1 px. Nothing else changes.
- Keyboard focus is a 2 px saffron outline with a 2 px gap.

**Quiet panels**

- Groups on the ivory page sit in a quiet panel: a `--card` fill and a 1 px `--khat` hairline, with cut corners of about 9 px.
- Used for: the lobby table list, "Who owes whom", "Invite a friend", the stats blocks, the score line, and the four side boxes of the table on desktop.
- Lines between rows inside a panel use `--hair`. The last row has no line.
- A flat note (the "Best partner" note) is a plain `#f1e9d5` tint with cut corners and no line.

**What stays square**

- The lapis bars, the cloth, the turquoise "Your table" banner, sheets, the lapis reaction tray and the toast.
- Text boxes. They are square with a 1 px lapis line, so they stand out from the quiet panels.

The speaker button on a seat is the only round control. Playing cards have a small corner radius (7 % of the card width).

## Shapes and patterns

- **The eight-point star** is the mark of the site. It is two squares, one turned by 45 degrees. It holds a player's initial, the trump suit, and it fills the border patterns.
- **The star strip**: an 18 px high row of saffron star outlines on dark lapis, under the lobby top bar.
- **The cloth border**: a lapis band with the same saffron stars, 14 px wide on the phone and 22 px on desktop. A thin gold line runs inside it.
- **The banner ornament**: a large thin star medallion, half visible, at the end side of the "Your table" banner.
- Pattern only frames content. It is never under text.

## Game emblems

- Six small SVG marks, one per game. They are in `src/index.src.html` as symbols `e-hokm`, `e-shelem`, `e-spades`, `e-21`, `e-poker`, `e-charbarg`.
- Subjects: crown (Hokm), sun (Shelem), spade leaf (Spades), two cards (21), chip (Poker), four leaves (Charbarg).
- One family: a lapis shape and one saffron jewel, on a 48 by 48 grid.
- On a chosen (lapis) tile or chip the shape is ivory.
- Sizes: 38 px in a lobby row, 30 px in a form tile and in recent games, 26 px in a stats table, 22 px in a filter chip.
- Games are told apart by emblem and name. There is no colour per game.

## Playing cards

- Drawn in SVG and CSS. No card images.
- Ratio 1 to 1.44. Ivory face, 1 px dark lapis outline, corner radius 7 % of the width.
- Spades and clubs are lapis. Hearts and diamonds are red.
- Rank and small suit in the top-left corner, and again upside down in the bottom-right corner. One large suit in the middle. Court cards (J, Q, K) have a faint star behind the suit.
- Ranks are always Latin: A, K, Q, J, 10 to 2. Also in Persian.
- **Every card has a thin hard dark edge under it**: `box-shadow: 1px 2px 0 rgba(6,40,44,.45)`. It has no blur. It keeps overlapping cards apart. This is decided and stays.
- A card back is lapis with small saffron stars and an ivory outline.

## Table art

- Each game has its own line-art medallion in the middle of the cloth. Hokm has crowns, Shelem suns, Spades spades, Poker chips, Charbarg four leaves, 21 pairs of cards.
- The originals are in `src/art/`: cream lines on flat teal (`#0F6B6B`). Five are 1254 by 1254 px. Poker is an oval, 1536 by 1024 px (3 to 2).
- They were made by an image model and approved by the site owner. Use them as they are. Do not redraw them.
- The page does not show the originals. It shows a mask made from each one:
  - `make-art.py` scales the image to 720 px on the long side.
  - It reads the red channel. The teal ground becomes clear and the cream lines become solid.
  - It saves a white image with that alpha as WebP in `src/art/mask/`. The six masks are 325 KB together.
- On the cloth the mask is filled with ivory at **strength 0.2** (`opacity: .2`). It lies under everything else on the cloth.
- It is centred, at most 600 px wide, and scaled to fit.
- It must stay calm under the cards and the seat labels. Do not raise the strength.

## The table screen (Hokm)

The screen fills the window. It does not scroll.

**The cloth**

- Turquoise, with a very faint weave, the star border and the table art.
- Four seats: me at the bottom, my partner at the top, one opponent on each side.
- Play goes counter-clockwise. The cards of the current trick lie in the middle, each a little turned and nearer to the player who played it.
- When a trick is won, the winning card gets an ivory outline for a moment.

**Seats**

- A seat is the star with the initial, the name, a speaker button, and the player's cards as small card backs.
- **Gold marks the Hakem.** The Hakem's star is saffron, and a small saffron "HAKEM" tag sits under the name. This is true wherever the Hakem sits. Gold never means "me".
- My partner has the word "Partner" under the name.
- **Whose turn:** a thin ivory outline around the star that pulses slowly (2.8 s, between 30 % and 100 % strength). It is ivory, not gold. It is gentle on purpose, because the cards on the table already show the turn.

**Trump**

- One large suit mark in an ivory star, in the top-left corner of the cloth, with the small label TRUMP under it.
- The star is 50 px on the phone and 70 px on desktop.
- There is no trump box in the score line. The name of the Hakem is not repeated there.

**Score line**

- One slim line above the cloth. It is always visible, on phone and desktop.
- It shows: "We" with its tricks, the match points, the tricks of "They" with "They".
- Tricks are tally marks only. Four upright marks, and the fifth mark is struck across them. The tally sits right beside the team name. There is no "3 tricks" text.
- Match points are only the two numbers: "4 – 5". There is no "of 7" and no word "Points".
- For screen readers the numbers have the label "Points: We 4, They 5", and each tally has a label such as "We: 3 tricks".

**My hand**

- A row of cards at the bottom of the cloth. On the phone they overlap. On desktop they do not.
- Cards I may play are lifted by 9 px. Cards I may not play have a turquoise tint over them.
- Above the hand: my star and name, and on the other side "Your turn" with the reason, such as "You must follow Clubs".

**Turn timer**

- The person who opens the table chooses: no timer, or 20 seconds a turn.
- With a timer, the table stays calm for most of the turn. The countdown shows only in the **last 8 seconds**: a number beside "Your turn" and a 3 px bar that runs down.
- Without a timer, nothing is shown.

**Voice**

- Voice is the main way to talk at the table. Text chat is the smaller, second way.
- Each seat has a round speaker button (28 px, with a 44 px tap area).
  - Quiet: dark and see-through.
  - Speaking: ivory, with three small moving bars.
  - Muted by me: red, with a crossed speaker. A tap mutes or unmutes that player for me only.
- My own microphone is a button: "Mic on" (turquoise) or "Mic off" (light).
- People who watch can only listen. On desktop the voice box lists them: "Listening only: ...".
- Voice is a choice in the new-table form.

**Reactions**

- Six short, bold shouts: Nice one, Well played, Oof, Wow, Hurry up, Lucky.
- In Persian: ایول، دمت گرم، آخ آخ، عجب!، زود باش، شانسی بود.
- On the phone, the React button opens a lapis tray above the bottom row with the six buttons in two rows of three. Each is 52 px high.
- On desktop the six buttons are always visible in a side box.
- A sent shout lands on the cloth as a stamp: dark lapis with a double saffron line, very bold capitals, turned by 5 degrees, with the sender's name on a small saffron tag. It stays for 2 seconds.

**The top bar, the handle and the phone panel**

- The top bar holds: a Lobby button, the table name with one info line ("Hokm · Private · 3 watching"), and the language button.
- **The handle** is a small faint arrow on the top edge of the screen. It takes no room in the layout. The mark is 24 by 8 px at 30 % strength. Its tap area is 104 by 32 px. Right after the bar closes it is clear for a moment, then it fades.
- **On the phone** the bar is closed at the start. The handle opens one panel that drops down over the table. The panel holds the top bar and the score sheet. It closes by the handle at its bottom, by a tap outside, and by Escape. It has a 2 px saffron line at its bottom edge.
- **On desktop** the bar is open at the start and is part of the page. The same handle folds it away and brings it back.

**Score sheet**

- Title, then one line: "Match to 7 points · Stake €20".
- On the phone it also shows both teams by name, with their tally and the match points in large numbers.
- Then a list of the hands, newest first: hand number, Hakem, trump suit, tricks for We, tricks for They. The winner's number is bold. The current hand is the marked row.

**Bottom row on the phone**

- Three buttons, 44 px high: Mic, Chat, React. There is no Score button.
- Chat opens a sheet.

**Side column on desktop** (340 px wide), from top to bottom: Voice, Score sheet, Reactions, Chat.

**End of a hand**

- A turquoise layer covers the cloth with the result ("Your team wins the hand" and the tricks).
- The button on it, "Play this hand again", is mock-only. What comes after a hand is not designed yet.

## The lobby

- **Top bar** (lapis): the four-leaf mark and CHARBARG, the language button, my star and name. On desktop it also has the links Tables and Stats. The current one is saffron with a line under it.
- **Greeting**: "Good evening, Ali" in the plain font, bold. One grey line under it: "You are seated at one table. 6 more are open."
- **Your table**: a turquoise banner with a thin gold line inside. It shows the table name, one status line, and the main button "Back to your seat".
- **Tables**: the heading with a "New table" button, then the game filter, then the list.
- **Game filter**: chips for All and the six games, each with its emblem and a small count. On the phone the row scrolls sideways.
- **A table row** shows:
  - The emblem, the game name in small turquoise capitals, the table name, the host.
  - Seat pips (small diamonds): filled lapis is a person, turquoise is a bot, empty is free. Then "2 of 4 seats" and the names.
  - Terms, divided by thin lines: the state ("Waiting for 2 more" or "In play"), "Open to all" or "Private", "Bots allowed" or "No bots", the stake or buy-in, "Voice", and "1 watching".
  - One button: "Sit down" (dark) when a seat is free, "Ask to join" when the table is private, "Watch" when it is in play, "Invite" on my own table.
- **Who owes whom**: my total in large turquoise numbers, the lines that involve me (owed to me in turquoise, owed by me in red), a note that no real money moves, and a link to all accounts.
- **Invite a friend**: a choice between "Join Charbarg" and "My Hokm table", an email box, and "Send invite".
- On desktop these two are quiet panels in a side column (320 px). On the phone they open as sheets from the bottom tab bar.

## The new-table form

It opens as a sheet. Fields, in order:

1. **Game**: six tiles with emblems.
2. **Variant**: only for Poker. No-Limit Hold'em, Pot-Limit Omaha, Five-Card Draw.
3. **Table name**.
4. **Who can sit down**: any member, or only people I invite.
5. **Empty seats**: bots may fill them, or people only.
6. **Voice at the table**: on or off. A hint says that people who watch can only listen.
7. **Turn timer**: no timer, or 20 seconds a turn.
8. **Stake per match**. For Poker the label is "Buy-in". A hint says that all amounts on the site are in one currency.

Then Cancel and the main button "Open the table".

**A 21 table** is a normal table. Friends sit together and each plays against the computer dealer.

- It asks for: table name, who can sit down, voice, turn timer.
- It does not ask for bots. The computer is the dealer and an empty seat stays empty.
- It does not ask for a stake. One line says: "21 is played for fun. It has no stake and is never added to who owes whom."
- It has 5 seats.
- A player may sit down while a hand is in play, and joins at the next hand. So a 21 row in the lobby shows "Sit down" while it is "In play", if a seat is free.
- In the lobby its terms show "No stake" and nothing about bots.

**Currency** is one setting for the whole site. The admin sets it. There is no currency per table. The mockup uses the euro as the example.

## The stats and leaderboard screen

- Heading "Your numbers" in the plain font, with one grey line.
- **Summary**: three large numbers in one panel: matches played, matches won with the percentage, and money won and lost in total.
- **Your games**: one row per game with emblem, played, won, win percentage and money. The 21 row has no money. A note explains that 21 has no stake.
- **Leaderboard**: a line that says what is shown, a game filter (All and the five games with a stake), and a table: rank, player, played, won, win percentage, money. It is sorted by wins. My own row is marked.
- **Recent games**: emblem, table name, when, result with the final score, who I played with and against, and the money.
- **Best partner**: a flat note.
- Money won is turquoise with a plus sign. Money lost is red with a minus sign.
- On the phone the win percentage column is hidden.
- On desktop, recent games sit in a side column (370 px).

## Right to left (Persian)

**What flips**

- The whole page direction: bars, lists, panels, forms, tables, sheets, the tab order.
- Text alignment.
- The back arrow on the Lobby button.
- The banner ornament moves to the other side.
- The marked-row bar moves to the right edge.
- The score line: "We" is at the start side, so in Persian it is on the right. The tally marks mirror with it.

**What stays**

- The cloth. Seats do not mirror: my partner is at the top, the same opponent is on the left. Play stays counter-clockwise.
- The trump star stays in the top-left corner.
- My hand keeps its order. Cards are never mirrored, and ranks stay Latin.
- Email and number boxes are typed left to right.

**Numbers and money**

- Persian text uses Persian digits (۴ – ۵).
- Money in English is "€10". In Persian it is "۱۰ یورو".
- A signed amount keeps its sign in front of the number in both languages.

Persian text must be natural Persian. Do not translate word for word. The Persian strings in `src/index.src.html` are the reference.

## Phone and desktop

There is one breakpoint: **900 px**. Below it is the phone layout.

| | Phone | Desktop |
|---|---|---|
| Lobby and stats | One column. | Two columns. Side column 320 px (lobby) or 370 px (stats). Content is at most 1180 px wide. |
| Navigation | Bottom tab bar: Tables, Stats, Debts, Invite. | Links in the top bar. Debts and Invite are panels in the side column. |
| Sheets | Rise from the bottom, full width, at most 88 % of the height. A 2 px saffron line on top. | A centred box, 540 px wide, with a lapis line. |
| Lobby row | Name and button on top, seats and terms under it. | One line: name, seats and terms, button. |
| Table top bar | Closed at the start. Opens as a panel over the table. | Open at the start. Part of the page. |
| Score sheet, chat, reactions | In the panel, in a sheet, in a tray. | Always visible in the side column (340 px). |
| Bottom row (Mic, Chat, React) | Shown. | Not shown. Mic is in the voice box. |
| Cloth border | 14 px. | 22 px. The cloth is at most 1000 px wide. |
| Seat star | 38 px. | 46 px. |

## Measured values

Use these. Do not guess them.

- **Card width on the cloth**: `clamp(46px, min(13vw, 9vh), 84px)`.
- **Card width in my hand**: `clamp(54px, min(15.5vw, 12vh), 104px)`. On the phone each card shows 72 % of its width or less, and the last card shows fully.
- **Button heights**: 38 px normal, 42 px main action, 44 px in the bottom row of the table, 52 px for a reaction in the phone tray, 40 px for a form choice, 32 px for the language button.
- **Tap areas**: at least 44 px for the speaker button (28 px mark plus 8 px on each side) and the bottom row. The handle is 104 by 32 px.
- **Text boxes** use 16 px text, so Mobile Safari does not zoom in.
- **Safe areas**: the bottom tab bar, the sheets and the bottom of the table screen add `env(safe-area-inset-bottom)`.
- **Table screen height**: `100dvh`, with `100vh` as the fallback.
- **Phone panel**: at most the screen height minus 72 px. It slides in 0.2 s.
- **Timer**: 20 s a turn. The countdown shows for the last 8 s.
- **Shout stamp**: `clamp(30px, 9.5vw, 58px)`, weight 900, 2 s.
- **Handle fade**: clear (95 %) for 1.6 s, then down to 30 % by 3.2 s.
- **Card laid on the table**: fades in and slides 34 px from its player, in 0.28 s.

**Reduced motion** (`prefers-reduced-motion: reduce`): all animations and transitions are off. The turn outline is still there, as a steady ivory line. The handle is at its faint level. Nothing depends on motion to be understood.

Not measured: colour contrast ratios, and the layout of a phone held sideways.

## Mock-only parts

These are in the mockup to show the design. They are not part of the product.

- **The "Mock" tab** at the side and its sheet (turn timer, table art, emblem gallery). Its yellow dashed look is on purpose, so nobody takes it for design.
- **Words in the address** after `#`, such as `#table/fa/hold` or `#lobby/new/g21`. They exist for screenshots.
- **`phone-preview.html`** and the code in `build.mjs` that makes it.
- **Voice** is scripted. There is no audio. Who "speaks" follows a fixed loop.
- **The game** is a small script. The three other players are bots that finish the hand. The timer counts only on my turn.
- **All data** is sample data: the members, the tables, the debts, the chat, the stats, the past hands.
- **Buttons that only show a message**: Sit down, Watch, Ask to join, See all accounts, See all games. The invite form does not send an email.
- The greeting text is fixed. It does not follow the time of day.
