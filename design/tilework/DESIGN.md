# Charbarg design reference (Tilework)

This is the decided design of the site. It is for the developers who build and keep the real app.
The mockup in this folder is the picture of it. This file states the rules behind the picture.

**Where this file and a mockup picture differ, this file is right.** Some rules were decided after a picture was drawn. The section "Where the site differs from the mockup" lists them. If something is in neither, ask. Do not guess.

The design is final. The site owner accepted the look, the first screens and the three later batches of screens on 5 December 2026.

## Files in this folder

| File | What it is |
|---|---|
| `index.html` | The mockup. One file, no network. Open it with a double-click. |
| `phone-preview.html` | The same mockup in a 390 px wide box, for a look at the phone layout in a wide window. |
| `src/index.src.html` | The source of both files: all CSS, SVG and script. Read this for exact values and for the Persian text. |
| `src/build.mjs` | Builds both HTML files. Run `node design/tilework/src/build.mjs`. Never edit the two built files by hand. |
| `src/make-art.py` | Makes the table-art masks. Run `python3 design/tilework/src/make-art.py 720`. Needs macOS `sips` and `cwebp`. |
| `src/fonts/` | ROYALE Semibold, Vazirmatn (variable weight) and the Vazirmatn licence. |
| `src/art/` | The six table-art originals (PNG) and `mask/` with the light versions (WebP). |
| `screenshots/` | Five pictures: lobby and Hokm table on desktop and phone, and the table in Persian. |

Pictures of the other states are not kept here. Open the mockup at the address of the state instead.

## What the mockup holds, and how to open a state

The mockup has every screen of the site:

- the lobby and the new-table form;
- the table of each of the six games: Hokm, Shelem, Spades, Poker, 21 and Charbarg;
- the stats and leaderboard page, the Debts page and the admin settings;
- the pages for getting in: sign in, new password, sign up, guest, and their small states.

Every state has its own address. The "Mock" tab at the side opens a list, "New screens and states", that jumps to each one.

| Address | What it opens |
|---|---|
| `#lobby`, `#stats`, `#debts`, `#admin` | A page. |
| `#table` | The Hokm table in the middle of a hand. |
| `#table/s-wait` | One moment of the Hokm table. `s-` and a name choose the moment. |
| `#table/g-poker/s-nine` | One moment of another game. `g-` and a name choose the game. |
| `#auth/a-signin` | One of the getting-in pages. `a-` and a name choose the page. |
| `…/fa` | The same in Persian. |
| `…/hold` | The same with the clocks stopped, for a picture. |
| `…/bar1`, `…/bar0` | The table with the panel open or closed. |
| `…/lv` | The table with the "Leave the table?" question open. |
| `…/guest` | The table as a guest sees it. |
| `…/empty` | A page with nothing in it yet. |

In the app, the same states are the sample pages (`/sample/...`) and the gallery (`/gallery`). `apps/web/README.md` lists them.

## Where the site differs from the mockup

These rules were decided after the pictures were drawn. The site follows the rule. The picture was left as it was.

| What | The mockup shows | The rule |
|---|---|---|
| A table with no turn timer | "No timer", no countdown, and "it waits for you". | A turn still ends after 5 minutes, and the game plays for that person. The terms read "No timer · 5 minutes a turn at most". The countdown shows in the last 60 seconds. See "Turn timer". |
| Another player loses the connection | Two answers. The entry "Not used · … answer A: the game waits" pauses the game. | Answer B: the game goes on. Answer A is not used. |
| A guest in the lists of other people | The email address, "sina@example.com (guest)". | The name, "Sina (guest)". Nobody sees the address of another person. |
| Two or more bots at one table | "Bot" on each seat. | "Bot 1", "Bot 2". One bot alone is "Bot". |
| The number of seats | The new-table form has no field for it. | The form has the field "Players" for Poker (2 to 9) and for Charbarg (2, 3 or 4). |
| The last person leaves a match | Not drawn. | Two more answers to "Leave the table?". See "Leaving a table". |
| One table open in many tabs | Not drawn. | A page says "This table is open in another tab". See "Connections and seats". |
| Charbarg for three players | Not drawn. | The two others sit left and right. The seat at the top is empty. |
| The "Other" currency in the admin settings | Two boxes: name and sign. | One box: the currency code, three letters, such as SEK. |
| The goodbye page of a guest | Stays when the page is loaded again. | It shows right after the guest leaves. The guest stays signed in until the table closes, so a reload leads back to the table. |
| "You were away too long", at a table with no bots | The old cloth under the layer. | The table before a game under the layer, because that is what the table is then. |
| Watching a Poker table | "Sit here" on the free seats at the sides. | The free seat at the bottom says "Sit here" too. |
| My hand on a phone | One row for every hand. The cards I may play are lifted. | A person chooses one of three layouts in the settings: big cards, a fan, or two rows. See "The three layouts of my hand". No card is lifted before I touch it. |
| Sound and motion in Hokm, Shelem, Spades and Charbarg | No sound. A played card slides in from 34 px, and cards appear when they are dealt. | Cards are dealt in packets, a played card travels from its player, a won trick slides to the winner, a capture in Charbarg slides to its player, and each of these moves has one sound. See "Sounds and motion". |
| Greeting, "See all games" | A fixed "Good evening". The link only shows a message. | The greeting follows the clock. "See all games" shows the rest in place, and "Older games" loads more. |

Small shifts of a few pixels between the mockup and the site are not listed here. They are not rules.

**Designed, and not built yet** (5 December 2026). The design below is still the rule for these:

- The line under the invite form and the list of sent invites. See "Invites".
- "Ask the host for an invite" on the goodbye page.
- The amounts in "Leave the table?" at a table with no bots. Until the server can give them, the site says the rule in words and lists no amounts.
- The reason on a link that does not work. The server gives one refusal for all three reasons, so the page shows the line that names all three.
- The score and the line about my partner in "You were away too long".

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
- **ROYALE** (Semibold) is only for the site name and for section headings. Its licence is bought. Examples: CHARBARG, TABLES, WHO OWES WHOM, LEADERBOARD, SCORE SHEET, the title of a sheet.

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
    A view where the screen must not push the person to one choice has no main button: insurance in 21, Hit or Stand in 21, and Fold, Call and Raise in Poker.
- **The page gives no advice.** It never marks out one card, one bid or one choice for the person whose turn it is: players would think that the game knows the cards and tells them the best move. It shows what the rules allow and what they do not (the tint on a card that may not be played). Nothing is lifted, lit or chosen before the person touches it. A number that needs a start (a bid, a bet) starts at the lowest the rules allow, whatever the cards are. (The mockup lifts the cards that may be played, starts the Spades bid at 4 and the 21 bet at 50, and makes "Raise" the main button. The site does not.)
  - **One exception: the only card I can play.** When it is my turn and exactly one card can be played, with nothing to choose, the page lifts that card by itself. That is not advice: there is no other play. See "The only card I can play".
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
- Used for: the lobby table list, "Who owes whom", "Invite a friend", the stats blocks, the blocks of the Debts page and the admin settings, the score line, the four side boxes of the table on desktop, and the strip "A bot plays for you" in the lobby.
- Lines between rows inside a panel use `--hair`. The last row has no line.
- A flat note (the "Best partner" note, "How it is counted") is a plain `#f1e9d5` tint with cut corners and no line.
- A box that says who invited me, or that a password is saved, is a quiet panel with a lapis star or an emblem at its start.

**What stays square**

- The lapis bars, the cloth, the result layer on the cloth, the turquoise "Your table" banner, the turquoise band of the getting-in pages, sheets, the lapis reaction tray and the toast.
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

## The table screen: what every game shares

The screen fills the window. It does not scroll. All six games use the same frame. A game changes only what its play needs.

In the app: `TableShell.tsx` is the frame, `TableCloth.tsx` the cloth with up to four sides, `Seat.tsx` a seat, and each game has its own folder under `src/screens/table/`.

**The cloth**

- Turquoise, with a very faint weave, the star border and the table art of the game.
- I sit at the bottom. In a game of two teams my partner is at the top and one opponent is on each side.
- Play goes counter-clockwise. The cards of the current trick lie in the middle, each a little turned and nearer to the player who played it. They overlap, in a fixed order, so every rank and suit shows: see "The cards in the middle".
- When a trick is won, the winning card gets an ivory outline for a moment. Then the cards of the trick slide to the player who won it.
- A card that is played travels from its player to its place, cards are dealt in packets, and both have a sound: see "Sounds and motion".

**Seats**

- A seat is the star with the initial, the name, a speaker button, and the player's cards as small card backs.
- One small line can stand under the name: "Partner", "Host", "Dealer", a bid, "Reconnecting".
- **Gold marks one role, never "me".** In Hokm it is the Hakem. In Shelem it is the declarer. The star is saffron, and a small saffron tag sits under the name.
- **Whose turn:** a thin ivory outline around the star that pulses slowly (2.8 s, between 30 % and 100 % strength). It is ivory, not gold. It is gentle on purpose, because the cards on the table already show the turn.
- **An empty seat** is a dashed star with the words "Empty seat". For a member at the table it has a plus mark, and a tap opens the invite form. For a person who watches, a tap sits down.
- **A bot** is a turquoise star with a small diamond, the same mark as a bot pip in the lobby. Its name is "Bot". Two or more bots are "Bot 1", "Bot 2". A bot that plays for a person who left has "for Mina" under the name.
- A player who lost the connection has a dimmed star (45 %) and "Reconnecting" under the name.
- **A player who left the table** has a stamp across the star: "LEFT" («ترک کرد»), in the look of a rubber stamp. It is an ivory plate with red ink and a double red line, very bold capitals, turned by 8 degrees, flat. The star under it is dimmed (45 %). The name stays as it is, and the seat does not also say it in words. A folded poker seat is dim, but its stamp is not. A seat that a bot took over has no stamp: the bot plays there. The score sheets say it with a small mark under the name. The stamp came after the mockup: the app is the picture for it.

**The corner mark**

- One mark in an ivory star sits in the top-left corner of the cloth, with a small label under it.
- The star is 50 px on the phone and 70 px on desktop.
- Hokm and Shelem: the trump suit. Spades: the spade mark that says if spades are broken. Charbarg: the deck with the number of cards left.
- Poker and 21 have no corner mark.

**Score line**

- One slim line above the cloth. It is always visible, on phone and desktop.
- It shows my side at the start, the other side at the end, and the match score in the middle.
- The match score is only the two numbers: "4 – 5". There is no "of 7" and no word "Points". For screen readers the numbers have a label, such as "Points: We 4, They 5".
- Beside each side stands what that side has in this hand. Each game has its own: see the games.
- The sides are "We" and "They". With two players they are "You" and the name of the other player.
- Poker and 21 have no sides. Their line holds three short facts, such as "Hold'em · Blinds 1 / 2 · Hand 14".

**My hand**

- My cards lie at the bottom of the cloth. In Hokm, Shelem and Spades each person chooses how they lie, in the settings: bigger cards in one row, a fan, or two rows. See "The three layouts of my hand". In the other games the hand is a plain row.
- Cards I may not play have a turquoise tint over them. Cards I may play lie in the row as they are: no card is lifted before I touch it.
- **A card is played with two taps**, in every game where a tap on a card plays it (Hokm, Shelem, Spades; Charbarg has its own way, see there). The first tap lifts the card by 10 px, with the 2 px saffron outline of a chosen card, and plays nothing. The line beside my name then says "Tap the card again to play it". A tap on the lifted card plays it. A tap on another card lifts that one. A tap on the cloth beside the cards, or Escape, puts the card back. A tap outside the cloth does not: the chat, a reaction, the microphone and the settings are about something else. Two quick taps play the card at once, so a person who is sure loses no time. The keyboard works the same: Enter lifts, Enter again plays. A lifted card goes back by itself when the turn is over or the game played for me. The same on phone and desktop. (The mockup plays a card with one tap.)
- Above the hand is my own row: my star and name, and on the other side one bold line with one plain line under it. This is the "now" line. On my turn it says "Your turn" and the reason, such as "You must follow Clubs".
- When a game needs a choice from me, the controls sit between my row and my cards. See "Shared parts on the cloth".

**Turn timer**

- The person who opens the table chooses: no timer, or 20 seconds a turn.
- With a timer, the table stays calm for most of the turn. The countdown shows only in the **last 8 seconds**: a number beside "Your turn" and a 3 px bar that runs down.
- With no timer, a turn may still not take for ever. It ends after **5 minutes**. The countdown shows only in the **last 60 seconds**, so that "No timer" still feels like no timer.
- When the time of a player runs out, the game plays for them and a slip says so. See "Waiting, and the time-out slip".
- The terms of such a table read "No timer · 5 minutes a turn at most". The mockup says "No timer" and shows no countdown.

**The next hand**

- After the end of a hand the next one starts by itself after **4 seconds**. The result layer counts down: "Next hand in 4 seconds". In 21 it says "Next round".
- A new match never starts by itself. A person starts it.

**Voice**

- Voice is the main way to talk at the table. Text chat is the smaller, second way.
- Each seat has a round speaker button (28 px, with a 44 px tap area).
  - Quiet: dark and see-through.
  - Speaking: ivory, with three small moving bars.
  - Muted by me: red, with a crossed speaker. A tap mutes or unmutes that player for me only.
- My own microphone is a button: "Mic on" (turquoise) or "Mic off" (light).
- People who watch can only listen. On desktop the voice box lists them: "Listening only: ...". The line is not shown when nobody watches.
- Voice is a choice in the new-table form.

**Reactions**

- Six short, bold shouts: Nice one, Well played, Oof, Wow, Hurry up, Lucky.
- In Persian: ایول، دمت گرم، آخ آخ، عجب!، زود باش، شانسی بود.
- On the phone, the React button opens a lapis tray above the bottom row with the six buttons in two rows of three. Each is 52 px high.
- On desktop the six buttons are always visible in a side box.
- A sent shout lands on the cloth as a stamp: dark lapis with a double saffron line, very bold capitals, turned by 5 degrees, with the sender's name on a small saffron tag. It stays for 2 seconds.

**The top bar, the handle and the phone panel**

- The top bar holds: a Lobby button, the table name with one info line ("Hokm · Private · 3 watching"), the button "Leave the table" (desktop only) and the language button.
- "Lobby" keeps my seat. "Leave the table" gives it up. See "Leaving a table".
- **The handle** is a small faint arrow on the top edge of the screen. It takes no room in the layout. The mark is 24 by 8 px at 30 % strength. Its tap area is 104 by 32 px. Right after the bar closes it is clear for a moment, then it fades.
- **On the phone** the bar is closed at the start. The handle opens one panel that drops down over the table. The panel holds the top bar, the score sheet and, under it, the button "Leave the table". It closes by the handle at its bottom, by a tap outside, and by Escape. It has a 2 px saffron line at its bottom edge.
- **On desktop** the bar is open at the start and is part of the page. The same handle folds it away and brings it back.

**Score sheet**

- Title, then one line with the terms: "Match to 7 points · Stake €20".
- On the phone it also shows both sides by name, with what they have in this hand and the match score in large numbers.
- Then a list of the hands, newest first. The current hand is the marked row. The columns are the game's own.
- A seat keeps the name of its player in the sheet, also after the player left.

**Bottom row on the phone**

- Three buttons, 44 px high: Mic, Chat, React. There is no Score button.
- Chat opens a sheet.

**Side column on desktop** (340 px wide), from top to bottom: Voice, Score sheet, Reactions, Chat.

**My settings for play** (the mockup has no picture of them; sample pages `/sample/tables/t1` and `/sample/account`)

- Two switches belong to the person, not to a table: **Game sounds** (on at the start) and **Auto-play** (off at the start). They are kept with the account, also for a guest, so they are the same on every device.
- A switch is a row: its name at the start side, and "On" and "Off" as a form choice at the end side (40 px high, the chosen one solid lapis). There is no new control for it.
- Under "Auto-play" stands one line: "When you can play only one card, the game plays it for you." What it does: see "The only card I can play".
- **On the phone** the two rows stand in the panel behind the handle, under the score sheet and above "Leave the table". A change takes two taps: the handle, then the switch.
- **On desktop** the top bar has the button "Settings", before "Leave the table". It opens the sheet "Settings" with the two rows.
- A person who watches has them too.
- **On "My account"** the same two rows are in a box "At the table". There "Game sounds" has a line too: "The sounds of the cards and of your turn. This does not change the voice of the people at the table."
- **A tap saves.** There is no Save button. The switch shows the new value at once. If the server refuses it or cannot be reached, the switch goes back and one red line says "This was not saved. It is as it was." So the page never shows a value the account does not have.
- The name is "Game sounds" and not "Sounds", because "Voice" is already the name of the talk at the table, and in Persian both would be «صدا».
- **The third setting is "My cards"**: the layout of my hand, one of three. It is a row of three tiles, each with a small drawing of the layout over its name: "Big cards", "Fan", "Two rows". The chosen tile is solid lapis, like every chosen option. The drawings say it without words, and the hand under the panel changes at once, also in the middle of a hand. A person who never chose has "Two rows", because it measured best. On desktop one line under the tiles says: "“Two rows” is for the phone. On a wide screen the cards lie in one row."
- On a small phone the score sheet in the panel gives way to the settings: it keeps 148 px, enough for its head and the two sides, and scrolls. On a phone shorter than that needs, the whole panel scrolls.

## Shared parts on the cloth

Every game builds its moments from these few parts. Do not invent a new one where one of these fits.

| Part | What it is | In the app |
|---|---|---|
| Words in the middle | One bold line and one or two plain lines, in ivory, where the trick lies during play. Used before a game. | `moments/BeforeGame.tsx` |
| Brief | One bold line, one plain line and up to three buttons, in ivory, in the place of my hand when I hold no cards. | `moments/Watch.tsx`, `moments/BeforeGame.tsx` |
| Pad | A small ivory box with cut corners in the middle of the cloth. It holds a list or a small table the players must read: the calls, the bids, the pots. | `bidding/` |
| Controls | Buttons on the cloth, between my row and my cards. Each is at least 42 px high. At most one is the main (saffron) button. | per game |
| Slip | A small ivory note with cut corners, low in the middle of the cloth: one bold line and a short text. It tells news and does not stop play. At most 350 px wide on the phone, 400 px on desktop. | `moments/Slip.tsx`, `moments/Notice.tsx`, `moments/Timeout.tsx` |
| Result layer | A turquoise layer (93 % strength) over the whole cloth. It holds a small saffron label, a title, large numbers, a few lines, and at most two buttons and one link. It stops play. | `moments/Result.tsx` |

Rules for them:

- A slip is for something that happened to someone: a player left, lost the connection, ran out of time, or I am back.
- A result layer is for an end or a stop: the end of a hand, the end of the match, my lost connection.
- A list of who owes whom on a layer is an ivory slip inside it.
- A chosen card in my hand is lifted by 10 px and has a 2 px saffron outline.
- A card back that lies in my own hand (Spades, before I look) is the lapis back with an ivory edge.
- An empty place for a card (the Poker board) is a dashed ivory outline.
- A card named in a line of text is its rank and its suit mark, such as 4♣. Hearts and diamonds are red on ivory. It is written left to right, also in Persian.

## The Hokm table

Four players in two teams, 13 cards each. The first team to 7 tricks wins the hand. The match goes to 7 points.

In the app: `HokmTableScreen.tsx`, `HokmCloth.tsx`, `hokmTable.ts`, and the files in `moments/`.

**In play**

- **Gold marks the Hakem.** The Hakem's star is saffron, and a small saffron "HAKEM" tag sits under the name. This is true wherever the Hakem sits.
- **Trump** is the corner mark: one large suit in the ivory star, with the label TRUMP. There is no trump box in the score line. The name of the Hakem is not repeated there.
- **Score line**: the tricks of each side are a row of seven small diamonds, in the look of the seat marks of the lobby (◆◆◆◇◇◇◇). One fills with lapis for each trick won, from the team name outward. Seven filled diamonds: the hand is won. So a person sees at once what the marks count and how far a side is. The diamond of a trick that was just won comes in with a small move (0.36 s, a little larger and saffron at the start); with reduced motion it only fills. The row sits right beside the team name. There is no "3 tricks" text. Each row has a label for screen readers, such as "We: 3 of 7 tricks". A diamond is 6 px on a phone (5 px on a phone narrower than 346 px, so 7 and 7 fit at 320) and 8 px on desktop. A person who watches reads the names of the players in place of "We" and "They"; on a phone the diamonds then stand under the names, so the names are not cut short. The score sheet on the phone has the same rows under the names of the two teams. (The mockup has tally marks here: four upright marks and the fifth struck across. Players took time to read them as tricks won.)
- **Score sheet**: "Match to 7 points · Stake €20". The columns: hand number, Hakem, trump suit, tricks for We, tricks for They. The winner's number is bold.

**Before the game** (`#table/s-wait`, `s-waitg`)

- The seats that are taken show their players. The others are empty seats.
- In the middle: "Waiting for 2 more players", then the terms: "Match to 7 points · Stake €20 a player" and "Bots allowed · No timer · 5 minutes a turn at most".
- My row says "Before the game" and "2 seats are free", or "You can start".
- The host has, in the place of the hand: "Invite someone", "Fill the seats with bots" (only where bots are allowed) and the main button "Start the game". The main button is dim until four players sit. One line says "Hokm needs 4 players."
- The host's own row says "You · Host". For the others, the host has the word "Host" under the name.
- A player who is not the host has no start and no bots button. One line says who starts: "Omid is the host and starts the game. Bots can take the empty seats." "Invite someone" stays, because a seated member may invite.
- If the host is not at the table, anyone seated may start.

**Who plays with whom, and the host arranges the seats** (the mockup has no picture of it; sample page `/sample/tables/new?people=4`)

- The people who sit across from each other play together: Hokm, Shelem, Spades, and Charbarg for four. Before, who played with whom was decided by who sat down first.
- **Everyone reads the two sides**, in the middle of the cloth, under the terms, as one bold ivory line: "You & Shirin against Babak & Mina". My side comes first and I am "You". A person who watches reads the names: "Ali & Shirin against Babak & Mina". A free seat is named: "You & Shirin against two free seats", "You & a free seat against Shirin & a free seat". With one person alone at the table the line is not there. The line is narrower than the words over it and breaks into even lines, so it stays clear of the names of the seats beside it, also at 320 px. The word "Partner" under the player across stays.
- **A free seat that a bot will take** says so: under "Empty seat" stands "or a bot", where bots are allowed. At a table of a match the bots come when the match starts, into the seats that are free then. So the host places a bot by leaving its seat free.
- **Only the host** has one more button, under that line: "Arrange seats", small, with a soft ivory edge on the dark turquoise of the cloth. It stands in the middle, with the line it belongs to, and not in the row of "Invite someone" and "Start the game": that row stays as it is.
- **The sheet "Arrange seats"**: the seats as large buttons (70 px high, the whole width of a column), one column for each side with the small heading "Team 1" and "Team 2". So the picture of the sheet is the answer to "who plays with whom". Each button has "Seat 1" in small grey, the name in bold, and under it "You", "Host" or, for a free seat where bots are allowed, "or a bot". A finger never has to hit a small seat on the cloth.
  - A tap chooses a seat: a solid lapis fill, like every chosen option. A tap on the same seat takes the choice back. A tap on a second seat makes the two change places at once. With a free seat as one of them, the person moves there. Two free seats do nothing.
  - "Mix seats" (dark) mixes all seats at random.
  - One turquoise line says what was done: "Shirin and Babak changed places.", "Shirin moved to the free seat.", "The seats are mixed." After a mix that left the same people together it says what is true: "The seats are mixed. The same people play together as before. You can mix again." A refusal is red, in the same place: "Only the host can change the seats." / "The seats are fixed while a match is in play."
  - A table with no sides (Charbarg for two or three) has one list of seats and no headings.
- **The others** see the new seats at once, and a short note says who did it: "Ali changed the seats." A player who has another partner now reads "Ali changed the seats. You play with Sara now." The line of the two sides on their cloth is the new one. The host gets no such note: the sheet said it.
- **When the match starts** the seats are fixed: the button and the sheet go, and the line of the two sides goes with the table before the game. After the match the host can arrange again.

**Finding the first Hakem** (`s-deal`)

- Cards are dealt face up, one at a time around the table, until the first ace. Each card lands in front of its seat. One card comes every 0.6 s.
- The ace gets a saffron outline, and that seat turns gold.
- In the place of my hand: "Finding the first Hakem" and "Cards are dealt face up, one at a time. The first ace decides." Then "Babak is the Hakem" and "Babak got the first ace. The hand starts in a moment."

**The Hakem chooses the trump** (`s-trump`, `s-trumpw`)

- Every player sees only their first 5 cards.
- The Hakem sees, in the middle: the label "Choose the trump", four suit stars in two rows of two, and one button. A tap on a star chooses it and turns it saffron. The button says "Pick a suit" and is dim. Then it says "Spades is trump" and is the main button. So the choice takes two taps, and a slip of the finger costs nothing.
- Under the button: "You see 5 cards now. The other 8 come after."
- The other players see a dashed star with a question mark, "Babak is choosing the trump", and "These are your first 5 cards. The other 8 come after."

**The trump is named** (sample moments `trump-scene`, `trump-scene-move`; the mockup has no picture of it)

- When the trump is chosen, by a person, by a bot, or by the game for a Hakem who was too late, everyone at the table and everyone who watches sees it. Before this, a bot just set the trump and nobody saw it happen.
- First, for 1.7 s: the suit on a large ivory star in the middle of the cloth (40 % of the width of the cloth), and under it a lapis plate with a 1 px saffron edge. The plate says "Hearts is trump" in saffron, and under it who chose it, in ivory: "Babak chose it" or "You chose it".
- Then, in 0.8 s: the plate goes away and the star goes to the corner where the trump stands. It lands a little too small and springs back to its size (the slap). Then the corner mark stands as always.
- Nobody can play a card during the scene. The server holds the next turn, the timer and the bots for the same 2.5 s (`TRUMP_SCENE` in `packages/protocol`), so no time of a turn is lost.
- Reduced motion: the star and the plate show in the middle, then the trump stands in its corner. Nothing moves.
- A person who opens the table during the scene or later sees the trump in its corner at once, with no scene.
- The scene has one sound: a slap, when the suit shows in the middle. See "Sounds and motion".
- Shelem has the same scene. There the first card of the hand makes the trump: the card lands in the middle (0.5 s), then the star shows over it (1.2 s) and goes to the corner (0.8 s). The plate says "Babak’s first card" or "Your first card".

**End of a hand** (`s-hand1`, `s-handkot`, `s-handhk`)

A result layer:

- The label "Hand 10" and the title "Your team wins the hand" or "They win the hand".
- The tricks of both teams as two large numbers.
- What the hand was worth. A win is 1 point. **Kot** is 2 points: the other team took no trick. **Hakem Koti** is 3 points: the Hakem's team took no trick. Kot and Hakem Koti have a saffron tag and one line that says what it is.
- "Match 5 – 5".
- Where the Hakem goes: "Babak stays the Hakem." or "The Hakem moves on to Shirin." The Hakem stays when the Hakem's team won the hand.
- "Next hand in 4 seconds".

**End of the match** (`s-match`, `s-match0`)

A result layer:

- The label "Match over · 12 hands" and the title "Your team won the match" or "They won the match".
- The match points as two large numbers.
- With a stake: an ivory slip, "Who owes whom · stake €20 a player", with one line for each loser, such as "Babak owes you €20" and "Mina owes Shirin €20", and the note "Added to the accounts. No real money moves."
- With no stake the slip says "This table has no stake. Nothing is added to who owes whom."
- The main button "Play another match", the button "Back to the lobby", and with a stake the link "See all accounts".

The rule for the stake: it is one fixed amount per player per match. Each loser owes it to one winner. The same two people always settle with each other, whoever wins.

**A player left** (`s-leftbot`, `s-leftend`)

- At a table with bots: a bot takes the seat, with "for Mina" under its name. A slip says "Mina left the table. A bot plays in Mina's seat. The result of the match still counts for Mina."
- At a table with no bots the match ends. A result layer says "Match ended", "Mina left the table", and "This table has no bots, so the match cannot go on. The score was 4 – 5."
- With a stake, the slip on it lists what the one who left owes: "Mina owes you €20", "Mina owes Shirin €20". The rule under it: "A player who leaves owes the stake to each player of the other team. Babak owes nothing." The partner of the one who left owes nothing.
- The main button "Back to the lobby", the button "Stay and wait for a player", and the link "See all accounts".

## The tables of the other games

One design language. Each game changes only what its play needs.

**Shared by all five**

- The frame: the cloth with that game's table art, the seats as stars, the slim score line, the handle and the panel with the score sheet, Mic / Chat / React, the side column on desktop.
- The parts of "Shared parts on the cloth". No game has its own kind of box or layer.
- The ivory pulsing ring for the turn, and "{Name}'s turn" in my now line.
- The end of a hand is a result layer, and the next hand comes after 4 seconds.
- Leaving, watching, the time-out slip, the connection states and the guest work as in Hokm. See their sections.
- Each game's rules, texts and Persian words are in `src/index.src.html`, in the block "the tables of the other games".

**What each game has of its own**

| | Sides | Corner mark | Beside a side in the score line | Cloth |
|---|---|---|---|---|
| Shelem | We, They | Trump | Points made in this hand. The declarer's side shows them against the bid: "55/120". | Four sides |
| Spades | We, They | Spades broken or not | Tricks won against tricks bid: "3/7". Bags, on desktop. | Four sides |
| Poker | none | none | The line holds variant, blinds, hand number. | Poker's own: rows of seats around the board |
| 21 | none | none | The line holds "21", the bet limits, the round number. | 21's own: dealer, a grid of seats, my hands |
| Charbarg | We, They, or You and a name | The deck | One saffron diamond for each sur. Cards won, on desktop. | Two, three or four sides |

A fraction such as "3/7" is written "۳ از ۷" in Persian.

### Shelem

Four players in two teams, 12 cards each, and 4 cards apart (the widow). Match to 1165 points. In the app: `shelem/`, and `bidding/` for what it shares with Spades.

- **Gold marks the declarer**, the player who won the bidding. The tag under the name is the bid: "Bid 120".
- **Bidding** (`#table/g-shelem/s-bid`). An ivory pad, "Bidding", shows every call so far: one row for each seat, in the order they call. The highest bid has a saffron fill. A pass is grey. The row of the caller is marked.
  - My controls: a stepper from 90 to 165 in steps of 5, with the main button "Bid 120". Then "Pass", "Shelem" and "Blind Shelem".
  - One line explains the two special bids: "Shelem: your team must win every trick. Blind Shelem: the same, and you do not take the 4 cards."
- **The 4 cards** (`s-widow`). The declarer holds 16 cards, in two rows of eight. The cards that came from the widow have a saffron bar at the bottom, and a key says so. A tap chooses a card. The now line counts: "2 of 4 chosen". One line says how many points lie in the chosen cards. The main button is "Put these 4 down".
- **The first card makes the trump** (`s-lead`). The corner star is empty and says "No trump yet". The middle says "The suit of your first card becomes trump."
- **Play** (`s-play`). Under the trick stands what it is worth: "This trick: 15 points". An ace and a ten are 10 points, a five is 5, and each trick is 5.
- **End of a hand** (`s-made`, `s-fail`). The title says if the bid was made. One line: "Kaveh bid 120 · Trump: ♠". Two large numbers are the points made, with the points scored under each. A failed bid may cost double or triple, and one line says why. Then the match score.
- **Score sheet**: "Match to 1165 points · Stake €30". The columns: hand, declarer, bid, trump, points for We, points for They. A loss is red.
- **Options in the new-table form**: "A bid that is made scores": the points made, or only the bid (strict mode, off at the start). "A bid that fails costs": up to triple (on at the start), or double at most. A table where one of them is not as at the start says so in its terms: see "The lobby".

### Spades

Four players in two teams, 13 cards each. Match to 500 points. In the app: `spades/` and `bidding/`.

- **The corner mark** is a spade. While spades may not be led it is an empty dashed star with "Not broken". Once a spade was played it is the full ivory star with "Broken".
- Each seat shows its bid, and then its tricks, under the name: "Bid 4", "Won 2 of 4".
- **Bidding** (`s-bid`). An ivory pad, "Bids", lists the bid of each seat so far. The question is "How many tricks will you win?". A stepper from 1 to 13 with the main button "Bid 4", and the button "Nil" with one line that explains it. The stepper starts at the lowest bid.
- **Blind Nil** (`s-blind`). A seat whose team is 100 points or more behind gets its cards face down. The now line says "Your cards are face down". The text: "Your team is 120 points behind. You may bid Blind Nil before you look at your cards." The main button is "Look at my cards", the safe choice. "Blind Nil" is a light button beside it, with one line that explains it.
- **My lead while spades are not broken** (`s-lead`). My spades have the turquoise tint. The now line says "Not spades yet".
- **End of a hand** (`s-end`, `s-endnil`). A small table on the layer: bid, tricks won, bags (with the bags the team has now), a Nil that was made or failed, the cost of 10 bags, and the points of the hand in large numbers.
- **Score sheet**: "Match to 500 points · Stake €10". Each hand shows won against bid, the bags and the points for both sides.

### Poker

No-Limit Hold'em, Pot-Limit Omaha and Five-Card Draw, with 2 to 9 seats. One game is one hand, and the table goes on from hand to hand. In the app: `poker/`.

- **The cloth** is a column: rows of seats, the board with the pot in the middle, more rows of seats, then my own row and my buttons. Each row has one seat at the left edge and one at the right. With nine seats: two at the top, one row above the board, two rows under it, and me. The table art is the oval.
- **A seat** is a 30 px star, the name and the chips. Before it: the button "D" (a round ivory mark), "SB" or "BB" (small boxes), and the chips it put in this round in a saffron outline. An all-in is a filled saffron box. A seat that folded is at half strength with "Folded". An empty seat is the dashed star with "Empty", or "Sit here" for a person who watches.
- **The board** has five places. A card that is not dealt yet is a dashed outline. Under it: "Pot 186".
- **My own row**: my name, my chips, the name of the hand I hold now ("Two pair"), and my cards beside it. The name of my hand shows from the flop on, and always in Draw.
- **My turn** (`#table/g-poker/s-play`, `s-nine`). The now line says what it costs: "40 to call", or "Nobody has bet". Then quick amounts (Min, ½ pot, Pot, Max), a flat track with a saffron diamond to drag and a minus and a plus beside it, and the buttons: "Fold", "Call 40" or "Check", and "Raise to 80" or "Bet 13". The three are dark, with the same weight: none is the main button. The amount starts at the least.
- **An all-in to call** (`s-allin`): only "Fold" and "Call 174, all-in".
- **Showdown** (`s-show`). The shown hands lie beside their seats with the name of each hand. An ivory pad lists the pots: "Main pot 522 · Hamid · Three of a kind", "Side pot 64 · Dariush · Two pair". What a seat won is saffron. A hand that was not shown says "Not shown".
- **Between hands**: "Next hand in 4 seconds" and "Leave the table". Out of chips (`s-rebuy`): "You are out of chips" with "Leave the table" and the main button "Buy in again · €100".
- **Watching** (`s-sit`): "You are watching. Take an empty seat to play. The buy-in is €100. You post the big blind in your first hand." The main button is "Sit down · €100".
- **Omaha** (`s-omaha`): four cards in my row, overlapping. One line: "A hand uses exactly 2 of your 4 cards." The most I may bet is the pot: "Pot limit: 146 at most".
- **Five-Card Draw** (`s-draw`): no board. My five cards are a hand at the bottom. In the draw step I tap the cards to change, and the buttons are "Keep all 5" and "Change 3 cards". A seat that has drawn says "Changed 1" or "Kept all 5".
- **Score sheet**: the terms, then one row for each player: bought in, chips, up or down. A player who left stays in the list with "(left)". **The column "up or down" always adds up to zero.** While a hand is in play, a note says that chips are shown as they were at the start of the hand. Under it, "Last hands": hand number, won by, pot, with which hand.
- **In the new-table form**: variant, players, small blind, big blind, and "Buy-in" in the place of the stake. A hint: "Every player sits down with this many chips. 1 chip counts as 1 euro."

How a Poker table becomes who owes whom: the table is settled once, when it closes. What each person won or lost is what they left with, less what they bought in for. The site turns that into the fewest payments between the people. Bots are not in it. A table with play chips, where a chip is worth nothing, adds nothing to the accounts. The mockup has no picture of a closed Poker table.

### 21

Five seats. Each player plays against the computer dealer. No stake and no bots. One game is one round. In the app: `twenty-one/`.

- **The cloth**: the dealer at the top, the four other seats in a grid of two by two, my own row and my hands at the bottom.
- **The dealer** has the bot diamond, the word "Dealer", the total in a small ivory box, and the cards as a fan. One card is face down until the players are done.
- **Another seat** shows its star, name and chips, then its hands as small fans with their totals, or one line of words: "Bet 100", "Choosing a bet", "Sits out this round", "Insured". A seat that sits out is dim.
- **My hands** are large. I can hold up to four after splits, side by side. The hand in play has an ivory outline. The hands that still wait are dim. A soft total is written "7 or 17".
- **Betting** (`#table/g-21/s-bet`). Everyone bets at the same time. Quick amounts (10, 50, 100, 500), a stepper in steps of 10, "Sit out", and the main button "Bet 50". A bet is between 10 and 500. The stepper starts at the lowest bet.
- **Insurance** (`s-ins`). When the dealer shows an ace: "Insurance?" and what it costs. Two buttons of the same weight: "No insurance" and "Insurance · 25". Neither is the main button.
- **My turn** (`s-play`, `s-split`). "Hit" and "Stand" are both dark, with the same weight. "Double" and "Split" are light. There is no main button on this row: gold would point at one play.
- **End of a round** (`s-end`). Each hand has a small tag with how it ended and what it won or lost: Blackjack, Win, Push, Lose, Bust. A win is a filled saffron tag. My row says "This round: +100". Then "Next round in 4 seconds" and "Leave the table".
- **Free refill** (`s-refill`): "You ran out of chips. You get 1000 free chips for the next round."
- **Score sheet**: "Each player against the dealer · Play chips, no stake". Each player with chips and the result of this round. Then "Your last rounds": round, hands, bet, result.

### Charbarg

Pasur, for 2, 3 or 4 players. Four players are two teams. Match to 62 points. In the app: `charbarg/`.

- **Seats**: with two players the other one sits at the top. With four, my partner is at the top. **With three, the two others sit left and right, and the top is empty.** The dealer has "Dealer" under the name.
- **The corner mark** is the deck: a card back with the number of cards left, and the label "Deck". At the last deal it is an empty outline with "Last round".
- **The table**: the cards that lie face up are in the middle, in rows of four. At a table for two they are in rows of five.
- **My turn takes two taps**: I tap a card, and then I confirm. A card that can capture must capture, so a wrong tap would cost a card.
  - It captures in one way (`#table/g-charbarg/s-four`): the cards it takes get a saffron outline, and the main button says "Take 1 card" or "Take 2 cards".
  - It captures in more than one way (`s-choose`): each way is one button that names its cards, such as "7♠" and "5♦ 2♣". The chosen way is a solid lapis fill. No way is chosen until I choose one: until then the main button is dim and says "Choose what to take".
  - It captures nothing (`s-stay`): "This card captures nothing. It stays on the table." and the main button "Put it on the table".
  - **A second tap on the chosen card plays it** when nothing is left to choose: the card captures in one way, or it captures nothing. Two quick taps play it at once. The main button stays and does the same. With more ways than one a second tap plays nothing and picks no way: I choose a way, and the button plays. Where I may say "per shodam" with the play, a second tap plays nothing too: the switch stands beside the button, and a tap on a card must never say it or pass the chance unseen. A tap beside my cards and the controls, or Escape, puts the chosen card back, as in the other games. A chosen card is forgotten when the turn is over. (In the mockup a tap on the chosen card puts it back, and only the button plays.)
- **A sur** (`s-sur`): the empty table carries the stamp "SUR", in the look of a shout, with "You cleared the table. A sur is 5 points at the end of the hand." A saffron diamond joins my side in the score line.
- **The count** (`s-end`). The result layer has one row for each thing that counts: most clubs (with the number of clubs of each side), the ten of diamonds, the two of clubs, aces, jacks, surs. Then the points of the hand in large numbers, one line about who took the cards left on the table, and the match score.
- **Score sheet**: "Match to 62 points · Stake €5". Cards won and surs of this hand, then one row for each hand: points for each side, surs under them, and the match score.
- The small card backs of the other seats stand apart, so that four cards read as four.

## Leaving a table

In the app: `moments/Leave.tsx`.

- **The control** is the button "Leave the table". On desktop it is in the top bar, beside the language button. On the phone it is in the panel behind the handle, under the score sheet.
- "Lobby" and "Leave the table" are two things. "Lobby" keeps my seat. "Leave the table" gives it up.
- It always opens one question in a sheet: **"Leave the table?"**, with the buttons "Stay at the table" (light) and "Leave the table" (dark). The question is asked every time, also when leaving costs nothing.
- Under the question stands one bold line and a few plain lines. They say what leaving means at this table, at this moment:

| The moment | The bold line | What it says |
|---|---|---|
| No game is in play | Your seat becomes free | "No game is in play, so leaving costs nothing." For the host: anyone at the table can start then. For the only person: the table closes. |
| A match is in play, bots are allowed | A bot takes your seat | The bot plays my cards, and I can take my seat back while the match goes on. With a stake: "The result still counts for you. The stake is €10 a player: if your team wins, you are owed €10. If it loses, you owe €10." |
| A match is in play, no bots | The match ends for everyone | With a stake it lists what I will owe, by name: "You owe Babak €20", "You owe Mina €20", and the rule: "A player who leaves owes the stake to each player of the other team. Shirin owes nothing." |
| I am the last person, and a bot plays for someone who left | Bots finish the match | "You are the last person here. Bots play the match to its end, and then the table closes. You can take your seat back until then." The result counts. |
| I am the only person, and all other seats were bots from the start | The table closes | "The match ends with no result, and nothing is added to who owes whom." |
| Poker | You take your chips with you | "You bought in for 200 and leave with 30. That is 170 down." During a hand: the game checks when it can, and folds when it cannot. |
| 21 | Your seat becomes free | "You leave with 1040 chips. 21 is played for fun: nothing is added to who owes whom." During a round: the game stands on my hands. |

- After leaving, a member is in the lobby, with the line "You left the table."
- The buttons "Leave the table" that Poker and 21 show on the cloth between hands open the same question.
- A person who watches has no seat, so they have no such button.

## Watching a table

In the app: `moments/Watch.tsx`, and `teams.ts` for the names of the sides.

- A person who is not seated sees the table with all hands as card backs. The seat at the bottom is the player who sits there.
- In the place of a hand is a brief: **"You are watching"**, then "All seats are taken." or "1 seat is free.", and "You hear the table. Only players can talk, react and write."
- When a seat is free, the brief has the main button "Sit down", and each empty seat has a plus mark. A tap on either takes a seat.
- The sides have no "We" and "They" for a watcher. The score line shows the names of the players ("Kaveh & Omid"). Where names do not fit, such as the head of the score sheet, it is "Team 1" and "Team 2".
- Under the cloth on the phone are two buttons: "Sound on" / "Sound off", and "Chat". There is no Mic and no React.
- The chat can be read. In the place of the text box is the line "Only players can write here."
- On desktop the voice box has the sound button in the place of the mic, and there is no reactions box.
- A watcher sees no card that is not on the table.

## Waiting, and the time-out slip

- **Another player's turn** is said in one way in all six games: "{Name}'s turn" in my now line, and the pulsing ring on that seat.
- When the game also says what I just did ("You called 40"), that is the bold line, and "{Name}'s turn" stands under it.
- **A player ran out of time.** The game plays for them, and a slip on the cloth says who and what: "Mina ran out of time. The game played 4♣ for Mina." For me: "You ran out of time. The game played 7♣ for you."
- The sentence names what the game did in that game: a card, a trump ("The game chose ♠ as the trump for you."), a pass, a check or a fold, a stand.
- The slip goes away with the next play.
- In the app: `moments/Timeout.tsx` (`TimeoutSlip`), with the sentence of each game inside.

## Connections and seats

In the app: `moments/Notice.tsx`, `moments/AwayEnd.tsx`, and `tableTimes.tsx` for the clocks.

The server keeps a seat for **120 seconds** after the page of a player is gone. It does not pause the game.

**Another player lost the connection** (`#table/s-recon2`, `s-recon2b`)

- The seat is dim, with "Reconnecting" under the name.
- A slip says: "Mina lost the connection. The game goes on. The seat is kept for 96 more seconds." The seconds count down.
- At a table with a turn timer it adds: "If Mina's time runs out, the game plays for Mina."
- Then what comes after: "After that, the match ends for everyone." At a table with bots: "After that, a bot takes the seat, and Mina can take it back." At Poker and 21: "After that, the seat is free again."
- I can play on under the slip.
- The mockup entry "Not used · Lost connection, answer A: the game waits" is the answer that was not chosen.

**My own connection is lost** (`s-offline`, `s-offlineb`)

- A result layer covers the cloth, over what I saw last: "Connection lost", "Trying to reconnect…", and in bold "Your seat is kept for 96 more seconds." The seconds are the page's own count.
- Then: "The game goes on. If your time runs out on your turn, the game plays for you." At a table with no timer: "The game goes on. If your turn takes more than 5 minutes, the game plays for you."
- Then what comes after the 120 seconds, as above: a bot takes my seat, or the match ends for everyone, or my seat is free and I leave with my chips.
- One main button: "Try now". The page also tries by itself.
- The score line, the buttons under the cloth, the side boxes and the leave button are dim and cannot be used.

**I am back in time** (`s-back`)

- My seat and my cards are as they were. A slip says "You are back. The game went on. When your time ran out, it played for you." At a table with no timer: "If a turn of yours took more than 5 minutes, the game played for you."
- The slip goes away with my next card.

**I was away too long**

- At a table with bots (`s-seatbot`): a bot plays in my seat. I see my table without my cards. My place shows the bot, with "for you". The brief says "A bot plays in your seat. You were away for more than 2 minutes. The match went on, and the result still counts for you." and has the main button **"Take my seat back"**.
- At a table with no bots (`s-awayend`): the match ended. A result layer says "Match ended", "You were away too long", the reason, and with a stake what I owe. The buttons: "Back to the lobby" (main) and "Sit down again".
- At Poker and 21 (`#table/g-poker/s-away`, `#table/g-21/s-away`): my seat is free again. A result layer says "You were away too long", that the hand in play was finished for me, and in an ivory slip what I left with: "You left with 30 chips. You bought in for 200 and left with 30. That is 170 down." The buttons: "Sit down · €100" (main; "Sit down again" in 21) and "Back to the lobby". When no seat is free, there is no main button, and one line says so.

**Taking my seat back**

- The server gives the seat back only to the person the bot plays for, and only while the match runs.
- The button "Take my seat back" is on the table (above), and in the lobby in the "Your table" banner, which then says "A bot plays in your seat. The result still counts for you." (`#lobby/botseat`).
- One tap gives the seat back at once: the same trick, my cards, and the line "You have your seat back." No question is asked, because nothing is lost.
- The same state shows after I left a match myself (`s-seatleft`). Its text is "You left this match. It goes on, and the result still counts for you."

**A bot plays for me, and I sit at another table** (`#lobby/botbusy`, `#table/s-seatbusy`)

- The server refuses the seat back as long as I sit at another table. So the seat is not offered. The screen says why, and offers the way.
- Lobby: the "Your table" banner shows the table I sit at now. Under it is a quiet panel: the label "A bot plays for you", the text "A bot plays in your seat at Quick Hokm. The result still counts for you. To take that seat back, leave Friday night Hokm first.", and a light button "Watch".
- Table: the brief says "A bot plays in your seat. You sit at Friday night Hokm now. To take this seat back, leave that table first. The result here still counts for you." One light button: "Go to Friday night Hokm".
- After I leave the other table, "Take my seat back" is there again.

**The table is open in too many tabs**

- One person can have a table open in 3 tabs or devices at the same time, and the lobby in 5. One more stops the oldest page.
- At a table, the page that stopped shows a result layer: "This table is open in another tab", "You opened this table in other tabs or on other devices. Only 3 can be open at the same time, so this page stopped.", the main button "Use this page", and "The oldest of the other pages stops then."
- For the lobby it is a page in the frame of the sign-in page, with the title "Charbarg is open in other tabs".
- The page does not connect again by itself.
- There is no picture of this in the mockup. In the app: `ElsewhereLayer` and `ElsewhereScreen.tsx`.

## A guest

A guest comes in by a table invite, needs no account, and can play at that one table only. In the app: `moments/Guest.tsx`, `GuestJoinScreen.tsx`, `GoodbyeScreen.tsx`.

- **The guest's limits**: no lobby, no stats, no Debts page, and no invites. An empty seat has no plus mark for a guest.
- **Top bar**: the word "Guest" in saffron capitals stands in the place of the Lobby button.
- One line says where the result is kept: "You are a guest at this table. What you win or lose is kept under sina@example.com." On the phone it is in the panel, above the leave button. On desktop it is a thin strip under the top bar.
- The guest's own name shows at the seat and in the score sheet.
- **Other people see a guest by name**, with "(guest)" after it where a list needs it: "Sina (guest)". They never see the address.
- **Leaving**: the same question as for a member, with one more line: "You are a guest here. To play again, ask Shirin for a new invite."
- **End of the match**: "Leave the table" stands in the place of "Back to the lobby", and the line "Kept under sina@example.com." in the place of the link to the accounts.
- **The goodbye page** (`#auth/a-bye`, `a-bye-bot`) is where a guest lands after leaving. It is in the frame of the sign-in page:
  - "Thanks for playing", and a box with the table and its host.
  - What happened: "You left the table.", or that the match ended there, or that a bot plays on.
  - The result as lines: "You owe Babak €20", or "Babak owes you €20", or "You owe nothing, and nobody owes you."
  - Where it is kept: "This is kept under sina@example.com. No real money moves on Charbarg: you settle it yourselves, and the other player marks it as paid."
  - "Want to play again?", one line that the site is invite-only, the dark button "Ask Shirin for an invite", and the link "Have an account? Sign in".

## The lobby

- **Top bar** (lapis): the four-leaf mark and CHARBARG, the language button, my star and name. On desktop it also has the links Tables, Stats and Debts. The current one is saffron with a line under it. A tap on my name opens the account sheet.
- **Greeting**: "Good evening, Ali" in the plain font, bold. It follows the time of day. One grey line under it: "You are seated at one table. 6 more are open."
- **Your table**: a turquoise banner with a thin gold line inside. It shows the table name, one status line, and the main button "Back to your seat".
- **Tables**: the heading with a "New table" button, then the game filter, then the list.
- **Game filter**: chips for All and the six games, each with its emblem and a small count. On the phone the row scrolls sideways.
- **A table row** shows:
  - The emblem, the game name in small turquoise capitals, the table name, the host.
  - Seat pips (small diamonds): filled lapis is a person, turquoise is a bot, empty is free. Then "2 of 4 seats" and the names.
  - Terms, divided by thin lines: the state ("Waiting for 2 more" or "In play"), "Open to all" or "Private", "Bots allowed" or "No bots", the stake or buy-in, "Voice", and "1 watching".
  - A Shelem table with rules of its own names them after the stake, in a few words: "Made bid: only the bid" and "Failed bid: double at most". The usual rules are not named.
  - A Hokm or Shelem table with less shuffle has one more term after that: "Light shuffle", or for Shelem also "Barely shuffled". The full shuffle is not named. These terms also stand at the table before the game (one line of their own), on the page of a guest and on the score sheet. A line of terms that is too long breaks at a dot, never inside a term. The mockup has no picture of them.
  - One button: "Sit down" (dark) when a seat is free, "Ask to join" when the table is private, "Watch" when it is in play, "Invite" on my own table.
- **Who owes whom**: my total in large turquoise numbers, the lines that involve me (owed to me in turquoise, owed by me in red), a note that no real money moves, and a link to all accounts.
- **Invite a friend**: a choice between "Join Charbarg" and "My Hokm table", an email box, and "Send invite". Under it the line with the link "Your invites": see "Invites". To my table, the members of the site come first, as a list of names: see "Invites: members from a list".
- **A table I am invited to** stands first in the list, the newest invite at the top, with a saffron tag over its row: "You are invited · by Ali" (ink on saffron, 12.5 px bold, square). The tag stays until I sit down at the table or the table closes. The mockup has no picture of it.
- On desktop these two are quiet panels in a side column (320 px). On the phone they open as sheets from the bottom tab bar.
- **When a bot plays in my seat** (`#lobby/botseat`): the "Your table" banner names that table, says "A bot plays in your seat. The result still counts for you.", and its main button is "Take my seat back". The greeting line says "A bot plays for you at one table. 5 more are open." That table is not in the list of open tables.
- **When a bot plays for me and I sit at another table** (`#lobby/botbusy`): see "Connections and seats".
- **With nothing in it**: see "Empty states".

## The new-table form

It opens as a sheet. Fields, in order:

1. **Game**: six tiles with emblems.
2. **Variant**: only for Poker. No-Limit Hold'em, Pot-Limit Omaha, Five-Card Draw.
3. **Table name**.
4. **Who can sit down**: any member, or only people I invite.
5. **Empty seats**: bots may fill them, or people only.
6. **Voice at the table**: on or off. A hint says that people who watch can only listen.
7. **Turn timer**: no timer, or 20 seconds a turn. Under it, not for 21: "With no timer, the game still plays a turn that takes more than 5 minutes."
8. **Stake per match**. It can be zero. For Poker the label is "Buy-in", with the hint "Every player sits down with this many chips. 1 chip counts as 1 euro." A hint says that all amounts on the site are in one currency.

Some games add fields, after the variant. They show only when that game is chosen:

- Poker and Charbarg: **Players**. 2 to 9 for Poker. 2, 3 or 4 for Charbarg. The mockup has no picture of this field.
- Shelem: "A bid that is made scores" and "A bid that fails costs". See "Shelem".
- Hokm and Shelem: **Shuffle**. "Full shuffle" (chosen at the start) or "Light shuffle"; Shelem has a third, "Barely shuffled". Hokm has no such choice: with it the Hakem's side wins too many hands. A hint says what it does: less shuffle gives longer suits; in Shelem the bids go higher, in Hokm the Hakem's side wins a hand more often; every seat gets the same chance. The mockup has no picture of this field.
- Poker: **Small blind** and **Big blind**.

Then Cancel, "Open and invite" (dark) and the main button "Open the table". "Open and invite" opens the same table with its invite sheet, on the list of members: the short way from a new table to the people I want to play with. Plain "Open the table" opens no sheet: a person who plays alone or with bots is not stopped by one. On a phone narrower than about 370 px the three buttons take two rows, with the main one alone in the last. (The mockup has two buttons.)

**A 21 table** is a normal table. Friends sit together and each plays against the computer dealer.

- It asks for: table name, who can sit down, voice, turn timer.
- It does not ask for bots. The computer is the dealer and an empty seat stays empty.
- It does not ask for a stake. One line says: "21 is played for fun. It has no stake and is never added to who owes whom."
- It has 5 seats.
- A player may sit down while a round is in play, and joins at the next round. So a 21 row in the lobby shows "Sit down" while it is "In play", if a seat is free.
- In the lobby its terms show "No stake" and nothing about bots.

**Currency** is one setting for the whole site. The admin sets it. There is no currency per table. The mockup uses the euro as the example.

## The stats and leaderboard screen

- Heading "Your numbers" in the plain font, with one grey line.
- **Summary**: three large numbers in one panel: matches played, matches won with the percentage, and money won and lost in total.
- **Your games**: one row per game with emblem, played, won, win percentage and money. The 21 row has no money. A note explains that 21 has no stake.
- **Leaderboard**: a line that says what is shown, a game filter (All and the five games with a stake), and a table: rank, player, played, won, win percentage, money. It is sorted by wins. My own row is marked.
- **Recent games**: emblem, table name, when, result with the final score, who I played with and against, and the money. Five show. "See all games" shows the rest in place, and "Older games" loads more.
- **Best partner**: a flat note.
- Money won is turquoise with a plus sign. Money lost is red with a minus sign.
- On the phone the win percentage column is hidden.
- On desktop, recent games sit in a side column (370 px).
- A member with no finished match is not on the leaderboard.
- With nothing in it: see "Empty states".

## Who owes whom: the Debts page

Who owes whom has its own page, "Debts" (`#debts`; in the app `/debts`, `DebtsScreen.tsx`, `PayForm.tsx`). "See all accounts" in the lobby box and on a result layer leads here.

- Heading "Who owes whom", and one grey line: "A running count across all games. No real money moves here."
- **Summary**: three large numbers in one panel: what is owed to me (turquoise), what I owe (red), and the total with its sign.
- **Your accounts**: one row for each person I played with: the star, the name, "3 games", and the amount with "owes you" (turquoise), "you owe" (red) or "Even".
- A tap opens the row. It shows the lines behind the amount, newest first: the emblem, the table name, when and "Won" or "Lost", and the amount with its sign.
- A payment is one more line in the same list, with a check mark: "Kaveh paid you", "8 days ago · marked by you".
- **Mark as paid**: only the person who is owed can do it. That person has the dark button "Mark as paid" in the open row. The other person reads "Only Mina can mark this as paid."
- The button opens a small sheet: "How much did Babak pay you?", the amount with the whole debt filled in, and the hint "You can enter a part of it. The rest stays open."
- **Between other members**: a short list of what others owe each other.
- A flat note, "How it is counted": "When a match with a stake ends, each loser owes the stake to one winner. Marking as paid only changes this record."
- On desktop the last two sit in a side column (370 px), as on the stats page.

## Invites

- Any member can invite new people to the site, up to a number. It is the number of the site, or a number the admin gave that member alone. A guest invited to one table does not count. The admin has no limit.
- Under the invite form, in the lobby panel and in the sheet, stands one line: "4 site invites sent · no limit for the admin", with the link "Your invites". For a member it counts what is left: "3 of 5 site invites left". (The mockup says "2 of 5 site invites used". Counting what is left never reads wrong when the admin makes a number smaller.)
- **A member with none left** reads, in place of the form to the site: "You have no invites to the site left." in bold, and under it "You can still invite a guest to a table." **A member whose number is 0** reads "You cannot invite to the site." With a table of their own, the form stays for that table only: the choice shows "My Hokm table" alone. With no table there is no form, only the words and the link "Your invites". The invite sheet at a table follows the same rule. The mockup has no picture of these.
- The link opens a sheet with the list (`#lobby/inv`). Each row: a star with the first letter, the address, "To the site" or "To a table, as a guest", when, and the state at the end: "Waiting" (grey), "Joined" or "Played" (turquoise).
- The host and the members who sit at a table may invite to it. A guest may not.

### Invites: members from a list

The mockup has no picture of any of this.

- **Two ways to invite to a table.** Under "Invite to", when "My Hokm table" is chosen, a second choice "Who": "Members" (chosen at the start) and "By email". The email way is the form as before. An invite to the site has only the email way. A guest has only the email way.
- **The list** shows every member and the admin by name, never an address, and not me. People who are on the site now come first. It is a box of rows with a hairline, 44 px a row, that scrolls by itself (at most 42 % of the height of the screen, or 308 px), so a long list keeps the button in reach. A list of more than 8 has a box "Find a name" over it.
- **A row**: a small square to tick, the name in bold, and at the end what the person does now, in small grey words divided by thin lines: "On the site" (turquoise, bold, with a small turquoise diamond before it), "At another table", "Invited". A person who sits at the table has only "At this table". A person who is not on the site and was not invited has no words.
- **Choosing**: a tap chooses a person, and a second tap takes the choice back. A chosen row is a solid lapis fill with ivory text and a saffron square with the check mark, like every chosen option. Several people can be chosen, 20 at most; with 20 the other rows cannot be chosen and the line under the list says "You can invite 20 people at a time." A person at the table, or invited less than 10 minutes ago, has no square and cannot be chosen.
- **Under the list** one grey line: "People on the site are told at once. The others get an email." Then the main button. Nobody is chosen for me: the button is dim and says "Choose who to invite". Then it says "Invite Sara" or "Invite 3 people".
- **What happened**, under the button, one line for each person, in turquoise: "Sara was told." / "Sara got an email." / "Sara was invited a moment ago." / "Sara sits at the table." In red: "The email to Sara could not be sent. They will see the invite on the site." A refusal of the whole invite (too many in this hour) is one red line, and the choice stays.
- The list is asked again every 15 seconds while it shows, so a friend who opens the site gets "On the site" by itself.

### Invites: the note

- When someone invites me while I have the site open, a note shows on whatever page is open: the lobby, another page of the site, a table. It is a lapis-dark box with a 1 px saffron edge, square, like the toast, with the emblem of the game and one sentence: "Ali invites you to the Hokm table “Friday night”."
- **On the phone** it lies at the top edge, as wide as the screen less 8 px a side (440 px at most). At a table that is over the score line and the seat across: never over the cards in play or my hand. **On desktop** it is in the corner at the end side, under the top bar, 344 px wide: as wide as the side column of a table, so it stays off the cloth.
- **Its buttons**: "Sit down" (saffron) when a seat is free for me; it takes the seat and goes to the table. "See the table" (light) when I cannot sit down now, with a grey line that says why: "Leave your table first." or "All seats are taken." Beside either one: "Not now".
- **At the table where I sit** the note has no way to the other table: going there would leave my game alone. It says "Leave your table first. The invite waits for you in the lobby." and has only "Close".
- **It goes by itself** after 30 seconds, or after 12 when there is nothing to do but to read it. The time does not run while a sheet lies over the page: the note waits behind it. Nothing is lost when it goes: the table keeps its mark in the lobby.
- **Two invites at once** are two notes, one under the other, the newest first, three at most. A new invite to the same table takes the place of the old note. The notes go when I sit down at that table.
- It comes in with a short slide from the top (0.22 s). With reduced motion it is just there.
- A person who was not on the site gets the email, and no note. They find the mark in the lobby, and at the table, in the place of "You are watching": "Ali invited you to this table."

## Getting in

Everyone who is not signed in lands on the sign-in page. In the app: `screens/auth/`, with `AuthLayout.tsx` as the frame.

**The frame**

- At the top a turquoise band with the cloth border, a large thin star medallion behind, the four-leaf mark with CHARBARG, the line "Card games with friends. Invite only.", and the language button in its corner.
- Under it one column, at most 440 px wide: a title in the plain font (23 px, bold), one grey line, the form, and links under the form.
- On desktop the band is at the side and the column beside it.
- The main button of a form is as wide as the form.
- A box with cut corners above a form says who invited me, or which table I was invited to.

**The pages**

| Page | Address | What it holds |
|---|---|---|
| Sign in | `#auth/a-signin` | "Charbarg is invite-only. To join, ask a member to invite you." Email, password, "Sign in", and the link "Forgot your password?". |
| Reset your password | `a-forgot` | One line, the email box, "Send the link", and "Back to sign in". |
| Check your email | `a-sent` | "If there is an account for …, a link is on its way. The link works for 1 hour." It does not say if the account exists. |
| Set a new password | `a-reset` | The new password, twice. At least 8 characters. "Save the new password". |
| Sign in, after a new password | `a-signin/saved` | A box with a check mark says "Your new password is saved. Sign in with it." The password box is empty. The server ends every login after a reset, so the page cannot say "you are signed in". |
| Create your account | `a-signup` | A box: "Shirin invited you to Charbarg. This invite is for sina@example.com." Name (other players see it), the email (it cannot be changed), a password, "Create account". |
| Join the table as a guest | `a-guest` | A box with the game emblem: who invited me, the table and its host, the terms. Name, the email (it cannot be changed) with "What you win or lose is kept under this address.", one line about what a guest is, and "Sit down at the table". |

**The small states.** Each holds a message and one step, not a form.

- **This link does not work** (`a-bad-signup`, `a-bad-reset-old`, `a-bad-guest-used`; `BadLinkScreen.tsx`). One page for the three kinds of link.
  - The first line is the reason, when the server tells it: the address is not complete, the link is too old, or it was used before. When it does not: "It may be incomplete, too old, or used before."
  - The second line is the next step. Sign-up link: "Ask the person who invited you to send a new invite. If you already made your account with it, sign in." Reset link: "Ask for a new link. It works for 1 hour.", with the main button "Send a new link". Guest link: "Ask the host of the table to invite you again."
- **The site cannot be reached** (`a-down`; `ServerDownScreen.tsx`): one line, the main button "Try again", and after a try with no answer "Still no answer. Wait a little and try again."
- **The goodbye page of a guest**: see "A guest".
- **Charbarg is open in other tabs**: see "Connections and seats".

## Admin settings

Only the admin sees this page (`#admin`; `AdminScreen.tsx`). The first account on the site is the admin. The way in is the account sheet: a tap on my name in the top bar opens "Your account", with my name, my address and role, "Admin settings" and "Sign out".

- **Currency**: one for the whole site. Four tiles: Euro, Dollar, Pound, Other. "Other" asks for the currency code. A note: changing the currency does not convert old amounts. Then "Save".
- **Invites per member**: a stepper with a minus and a plus, and the number between them. A note says what counts. A second note says that a member with a number of their own keeps it.
- **Members**: a table with the star, name and address, when the member joined, who invited them, and the invites left ("3 of 5": what is left of the number that holds for that member). The admin's row says "no limit". On the phone the two middle columns are hidden. A link shows all members.
- **The invites of one member**: the count in the list is a link. Under it stands "own number" in small grey when the admin gave that member a number. A number of 0 reads "Cannot invite". The link opens a sheet, "Invites of Mina", with three parts divided by thin lines. The mockup has no picture of it.
  - What holds now, as a short list: "Number of invites" ("5 · the site number" or "3 · their own number"), "Used", "Left", "Last renewed" (a date, or "Never").
  - "The number for Mina": a choice between "The site number (5)" and "Their own number". Their own number has the minus and the plus of the stepper, and between them a box to type the number in (0 to 1000). A number that cannot be saved gets the red line "Enter a whole number from 0 to 1000." beside "Save". Before it is saved, one line says what the number means: for 0, "With 0, Mina cannot invite to the site. A guest to a table stays possible."; for a number below what was used, "Mina has used 4. Nothing is taken back. They cannot send more." Then "Save" (dark).
  - "Renew invites": "The count starts again from zero. The people they invited stay.", and the button "Renew invites". After it: "Renewed. Mina has 5 left."

## Empty states

A page or a box with nothing in it yet uses one pattern: **one bold line that says what is not there, and one plain line that says when it will be.** No picture and no large mark. At most one button.

| Where | Address | The bold line | The plain line |
|---|---|---|---|
| Who owes whom, in the lobby | `#lobby/empty` | Nothing is owed | You owe nobody, and nobody owes you. Then the usual note. |
| The Debts page | `#debts/empty` | Nothing is owed | No match with a stake has ended yet. The three sums are not shown. |
| The lobby with no table | `#lobby/empty` | No table is open right now | Start one with "New table" and invite the others. |
| The lobby, one game chosen | | (a plain line only) | No open table for this game yet. |
| Stats: my games | `#stats/empty` | You have not finished a match yet | With the button "See the tables". The three sums are not shown. |
| Leaderboard, new site | `#stats/empty` | Nobody has finished a match yet | The board fills up after the first finished match. |
| Leaderboard, I have not played | `#stats/empty-me` | (the board with the others) | "You are not on the board yet. Finish one match to appear." |
| Recent games | | (a plain line only) | Your finished matches show here. |
| Invites | `#lobby/empty/inv` | You have not invited anyone yet | How many people I can invite. |
| Score sheet, before the first hand | | (a plain line only) | No hand has been played yet. |

In the lobby with no table the greeting line says "You are not seated at a table.", and there is no "Your table" banner.

## Right to left (Persian)

**What flips**

- The whole page direction: bars, lists, panels, forms, tables, sheets, the tab order.
- Text alignment.
- The back arrow on the Lobby button.
- The banner ornament moves to the other side.
- The marked-row bar moves to the right edge.
- The score line: "We" is at the start side, so in Persian it is on the right. The diamonds of the tricks mirror with it: they fill from the team name outward on both sides.

**What stays**

- The cloth, in every game. Seats do not mirror: my partner is at the top, the same opponent is on the left. Play stays counter-clockwise. The seats of Poker and 21 keep their places too.
- The corner mark stays in the top-left corner.
- The cards on the table, the Poker board and a fan of cards keep their order.
- A card named in a line of text: rank first, then the suit.
- My hand keeps its order. Cards are never mirrored, and ranks stay Latin.
- Email and number boxes are typed left to right.

**Numbers and money**

- Persian text uses Persian digits (۴ – ۵).
- Money in English is "€10". In Persian it is "۱۰ یورو".
- A signed amount keeps its sign in front of the number in both languages.
- A fraction such as "3/7" is "۳ از ۷".
- The texts inside the cloth (a brief, a slip, a pad, a result layer, the controls) are right to left, though the cloth is not.

Persian text must be natural Persian. Do not translate word for word. The Persian strings in `src/index.src.html` are the reference.

## Phone and desktop

There is one breakpoint: **900 px**. Below it is the phone layout.

The design size for the phone is **390 px wide**, held upright. Smaller phones, such as the iPhone SE, are not a target.

| | Phone | Desktop |
|---|---|---|
| Lobby and stats | One column. | Two columns. Side column 320 px (lobby) or 370 px (stats). Content is at most 1180 px wide. |
| Navigation | Bottom tab bar: Tables, Stats, Debts, Invite. | Links in the top bar: Tables, Stats, Debts. "Who owes whom" and "Invite a friend" are also panels in the side column of the lobby. |
| Sheets | Rise from the bottom, full width, at most 88 % of the height. A 2 px saffron line on top. | A centred box, 540 px wide, with a lapis line. |
| Lobby row | Name and button on top, seats and terms under it. | One line: name, seats and terms, button. |
| Table top bar | Closed at the start. Opens as a panel over the table. | Open at the start. Part of the page. |
| Score sheet, chat, reactions | In the panel, in a sheet, in a tray. | Always visible in the side column (340 px). |
| "Leave the table" | In the panel, under the score sheet. | In the top bar. |
| The guest's line | In the panel, above the leave button. | A thin strip under the top bar. |
| Getting-in pages | The turquoise band on top, the form under it. | Two halves: the band at one side, the form at the other. |
| Bottom row (Mic, Chat, React) | Shown. | Not shown. Mic is in the voice box. |
| Cloth border | 14 px. | 22 px. The cloth is at most 1000 px wide. |
| Seat star | 38 px. | 46 px. |

**As an app on the home screen of a phone** ("Add to Home Screen"): the site has no browser bars, and the phone lays its status bar (the clock, the battery) over the top. Every page starts with a lapis band of 8 px, fixed at the top edge. The status bar takes the lapis of the band, with a white clock, so the top of the phone reads as part of the bars of the site, and no line of the page is hidden or faded. The page begins under the band. In a browser the band is not there. The mockup has no picture of it.

What the phone gives up, so that everything fits with no scrolling:

- Poker with nine seats: a seat is a 30 px star with the name and chips in small text. The small card backs of the other seats are not shown. Shown hands at a showdown are 28 px wide.
- A hand of 12 or 13 cards overlaps, or lies in two rows: see "The three layouts of my hand". The card backs of my partner at the top are not shown in Spades, to make room for the corner mark.
- The 16 cards of the Shelem declarer are two rows of eight.
- Four hands in 21: each card is 42 px wide and covers two thirds of the card before it. The other seats show small cards with only the rank and the suit.
- Charbarg: the cards won this hand are not in the score line. They are in the score sheet. A choice between two captures is text ("5♦ 2♣"), not small card pictures.
- Spades: the bags are not in the score line. They are in the score sheet.

## The three layouts of my hand

On a phone a hand of 12 or 13 cards in one row shows only a thin strip of each card: 22 px of a card 60 px wide. The site owner asked for larger cards, looked at three samples, and decided: **all three are there, and each person chooses one** in the settings ("My cards", see "My settings for play"). The choice is kept with the account, so it holds for the next game and on another device. A person who never chose has two rows. The one row of before is not a choice.

They are for a hand that is played with two taps: Hokm, Shelem and Spades.

| | What it is |
|---|---|
| **Big cards** | Bigger cards in one flat row: `clamp(60px, min(18.5vw, 14vh), 120px)` wide. The lifted card rises by 12 px and grows by a tenth. On desktop a card shows its whole face, so there the lifted card only rises, by 10 px. |
| **Fan** | The same cards in an arc, like a hand of cards. Two cards are 2.4 degrees apart, and the whole fan is at most 28 degrees wide. The lifted card moves out along its own line by 14 px. |
| **Two rows** | Two rows on the phone when the hand has more than 9 cards. The second row lies over the lower part of the first (68 % of the width of a card), so the first shows its corner marks. The hand is sorted by suit, and the second row starts with a suit, at the place nearest to the middle: no suit is cut in two, unless a row would be longer than 9 cards. A card is `clamp(56px, min(16.5vw, 12vh), 104px)` wide. With 9 cards or fewer the hand is one row. On desktop it is the plain row: a card already shows most of its face there. |

What holds in all three:

- The two taps, the order of the cards, the tint over a card I may not play, the saffron outline of the lifted card, and that no card is lifted before I touch it. Cards are never mirrored, also in Persian.
- **A lifted card moves no other card.** So a second tap lands on the card it was aimed at.
- **A tap lands on the card that shows there.** Two thirds down a card, the part of it that shows is 18 px wide or more at 390 px (14 px at 320 px), also in the fan, where the cards come closer toward the foot. In two rows a card of the back row shows in its upper part, 44 px wide or more.
- **A larger corner mark on the phone.** The rank and the suit under it stand close to the edge of the card. The rank is 95 % as high as the part of the card that shows is wide, and at most 34 % of the width of the card. "10" has two signs, so it is set a little narrower. On desktop a card shows most of its face, and the corner mark stays as it is.
- The 16 cards of the Shelem declarer lie in two rows of eight in every layout, with the larger corner mark.
- **My hand gives room to the middle.** The cloth has a fixed height, and a layout is higher than the plain row. When the middle needs the room, the cards of my hand get smaller, so no part of the middle lies under my row: when the Hakem chooses the trump, in a bid, in a short window. When the play starts and the middle is small again, the cards are large again. The page measures it (`useHandFit` in `TableCloth.tsx`) and gives the styles one number, `--hand-fit`: 1 is the full size. Each layout has a smallest size. Big cards and one row of "Two rows" are never smaller than the plain row of before, and then exactly as high. The fan gets flatter first and its cards go down to 70 %. Two rows go down to 62 %, and not under 40 px: a card of a row still shows nearly all of its face.

Measured in the page, with 13 cards (16 December 2026). "Shows" is the width of the part of a card that is not covered. The last card always shows whole.

| Phone, 390 px wide | Card | Shows | Rank | Height of the hand |
|---|---|---|---|---|
| One row, as before | 60 px | 22 px | 16 px | 99 px |
| Big cards | 72 px | 21 px | 20 px | 127 px |
| Fan | 72 px | 17 px at the foot, 21 px at the top | 20 px | 147 px |
| Two rows | 64 px | 44 to 46 px | 22 px | 154 px |

| Phone, 320 px wide | Card | Shows | Rank | Height of the hand |
|---|---|---|---|---|
| One row, as before | 54 px | 17 px, and the rank is cut | 15 px | 90 px |
| Big cards | 60 px | 16 px | 15.5 px | 107 px |
| Fan | 60 px | 13 px at the foot, 16 px at the top | 15 px | 125 px |
| Two rows | 56 px | 33 to 40 px | 19 px | 135 px |

One row can never show more than the width of the hand divided by the number of cards: 326 px / 13 = 25 px at 390 px wide. A fan has the same limit, and loses room at its sides. Only a second row shows more. In every layout the cloth still fits with no scrolling, also at 320 by 568 px, and the middle keeps more room than a trick needs.

Measured with the room of the middle (16 December 2026), in every moment of Hokm, Shelem and Spades that has a hand, in English and Persian, at 1440 by 900, 1280 by 720, 1024 by 700, 390 by 844, 390 by 664 (an iPhone in Safari with its bars), 375 by 667, 375 by 548, 360 by 560 and 320 by 568 px. No layout takes room from the middle that the plain row of before left to it, with one exception: on a page 568 px high or lower, the bid of Shelem and of Spades did not fit before either (the sheet of the bids lies over my row), and two rows are 4 to 11 px higher there than the plain row.

The sample tables `/sample/hand/<a|b|c>/<13|12|8>/<rest|lifted|follow>` set one layout each (a big cards, b fan, c two rows) with 13 cards (Hokm), 12 (Shelem) or 8, when I lead, with one card lifted, or when I must follow a suit. Any sample table takes `?hand=big`, `?hand=fan` or `?hand=rows` in its address.

In the app: `src/ui/handLayout.ts` (the context, and the rows of "Two rows"), `src/ui/HandLayouts.css` (the styles), `src/sample/hand/` (the sample tables).

## The only card I can play

The site owner asked for it (16 December 2026): "If there is one option to play, select it anyways so next tap plays it. It doesn't need an option. The option should be for autoplay."

**For everybody, with no setting.** When it is my turn and exactly one card can be played, and there is nothing to choose, the page lifts that card by itself. It looks as it does after my first tap: lifted, with the saffron outline. One tap on it plays it.

- **No new words.** The line beside my name stays what it is at the start of my turn, for example "You must follow Clubs". It does not say "Tap the card again to play it", because I did not tap yet. (The site owner: the words were for a turn with a choice. Here there is none.)
- A tap on the cloth beside the card, or Escape, puts it back. Then it is not lifted again in that turn by itself: it needs my two taps, like any card. A tap outside the cloth (the chat, a reaction) leaves it lifted.
- The lift is forgotten when the turn is over. Nothing is lifted when it is not my turn.
- With two cards or more that can be played, nothing is lifted: that would be advice.

**Where.**

| Game | When |
|---|---|
| Hokm, Shelem, Spades | In the play of a hand, when the rules allow one card only: I must follow a suit and hold one card of it, or I hold one card. |
| Charbarg | I hold one card, it takes cards in one way or in none, and I may not say "per shodam" with it. The page chooses the card: the button under the cloth shows what the play does, as after my tap. |
| Never | A bid, the trump, the 4 cards put down in Shelem, a card with more than one way to take in Charbarg, a play with "per shodam", poker, 21. |

**With "Auto-play" on** (a setting of the person, off at the start): the page also plays that card for me.

- It waits first, 0.9 to 1.5 seconds, a new length each time. A card that flies out at once would tell the others that it was my only card of that suit. So the wait is about as long as a person takes, and not always the same.
- After it, the line beside my name says for 4 seconds: "Auto-play: your only card".
- If I tap the card myself before the wait is over, that is my play. Nothing is played twice.
- With "Auto-play" off the card only stands lifted and waits for my tap.
- The server knows nothing of it. The page sends the normal play, and nobody else sees my setting.

In the app: `src/ui/autoPlay.ts` (the wait, the line), `Hand` in `src/ui/PlayingCard.tsx` (Hokm, Shelem, Spades), `CharbargCloth.tsx`. Sample tables: `/sample/hand/<a|b|c>/<13|12|8>/only`; with `?auto=1` the sample person has "Auto-play" on.

## Sounds and motion

The site owner asked for it (16 December 2026): a swish when a card is dealt or pushed to the middle, and some motion with it. It is for Hokm, Shelem, Spades and Charbarg. Poker and 21 have none of it.

**What moves**

| When | What a person sees | How long |
|---|---|---|
| Cards are dealt | Packets of card backs fly from the dealer to the seats, round by round: in one round each seat gets one packet, the first seat first. My own cards come in when their packet lands. The packets are those of the game: 5 (Hokm, the first cards), 4 and 4 (Hokm, after the trump), 4, 4, 4 and 4 to the middle (Shelem), 5, 4, 4 (Spades), 4 and at the start of a hand 4 to the table (Charbarg). The dealer is the seat before the one that gets cards first. | 0.6 s for one round, 0.9 s for two, 1.2 s for three (`DEAL` in `packages/protocol`). Never one move for each card. |
| A card is played | It travels from its player to its place in the middle: a card of mine from my hand, the others from their seats. It lies at its own level from the start (the fixed order of the trick), so it never lies over a card first and then under it. | 0.3 s. It was 0.28 s before, so the game is not slower. |
| A trick is won | After a look of 1.1 s the cards slide to the player who won it and fade. | 0.42 s, inside the 1.6 s the trick was held before. No time is added. |
| Charbarg: a card is put down | It slides in from its player, a short way, as before. A card that takes cards does the same. | 0.28 s |
| Charbarg: a capture | After a look of 0.68 s the card and the cards it takes slide to the player who took them and fade. They pass over the cards that stay. | 0.4 s, inside the 1.1 s the capture was held before. No time is added. |

- **The page and the server keep the same time.** A won trick stays 1.6 s, the result of a hand 4 s after it, a deal 0.6 to 1.2 s: the server holds the next turn, its timer and the bots for the sum (`TRICK_GAME`, `CHARBARG_HAND_END` and `DEAL` in `packages/protocol`). A picture that is held keeps its end time when a new message comes in. Measured at a local table with bots (16 December 2026): from the last card of a hand to the first picture I can play, 6.23 s on the page, and 6.20 s is the wait of the server; after a trick 1.63 s and 1.60 s.
- **Nobody can play during a deal.** The picture of the deal is held, like the scene of the trump. The server holds the next turn, its timer and the bots for the same time, so no time of a turn is lost. The deal is the last thing its step shows: the search for the first Hakem, the end of a hand, the three passes of Shelem and the scene of the trump come first.
- Before the deal of a step the cards of that step are not there. During the scene of the trump in Hokm I hold my first five cards, and the other eight come after it. When all three passed in Shelem, the cards are gathered while the words show, and then the new ones are dealt.
- **Reduced motion**: nothing travels. The cards are there, a played card lies in its place, a won trick or a capture stays until its time is over. A sound stays where something is still seen at that moment (a card shows, cards are dealt, the trump shows). The sound of the slide of a trick or a capture is not played, because nothing slides.
- **A person who opens the table in the middle** sees the game as it is: no deal, no card on its way.

**What sounds**

The site owner listened to the first version and said what was wrong (16 December 2026): too many sounds, sounds with nothing to see, and "your turn" at the same moment as the card before. So two rules stand:

- **No sound without a move that the person sees at that moment.**
- **One move makes one sound.**

Every sound of the site is in this table. There is no other.

| Sound | What the person sees at that moment | When exactly |
|---|---|---|
| A soft tick (`flip`) | One card is turned face up in front of a seat, to find the first Hakem. | When the card shows. One for each card, also for the ace that ends the search. A card every 0.62 s. |
| One calm rustle (`deal`), 0.5 to 0.7 s | Packets of cards fly from the dealer to the seats, and my cards come in. | Once, when the deal starts. Not one for each packet: 12 swishes in a second were only noise. |
| A short swish (`card`), 0.3 s | A card travels from its player to the middle. In Charbarg: a card slides onto the table. | When the card leaves. It lasts as long as the travel. There is no second sound for the landing. |
| A longer slide (`take`), 0.5 s | The cards of a won trick slide to the player who won it. In Charbarg: a card and the cards it takes slide to their player. | When they start to slide: 1.1 s after the last card of the trick, 0.68 s after a capture. |
| A slap (`slap`) | The scene of the trump: the suit shows large in the middle. | When the suit shows. In Shelem the first card of the declarer names the trump: first that card travels with its swish, then the scene shows with the slap, 0.5 s later. |
| Two soft notes (`turn`) | The line beside my name says it is my turn, and my seat has its ring. | When I can act, **after the other sounds of that moment are over and 0.25 s more**. With the card of the player before me, that is about 0.55 s after that card left, so after it landed. Never together with another sound. When I play before the notes start, they do not play. |

What has no sound, because the others see no move: the calls of Shelem and Spades, the 4 cards the declarer of Shelem takes up and the 4 they put down, a card I lift in my hand, the result of a hand, the count of Charbarg, "per shodam", chat and reactions.

- **A picture sounds once.** The frame player gives each picture that comes on show a number (`news`), and the sounds play once for that number. A screen may copy a picture on every render (Charbarg does, and every game does while the connection is lost): the copy has the same number and is silent. A picture that only takes the place of the picture of the same step (a seat was taken back, a player left) has no number and no sound. A fixed picture of a sample page has none either.
- **A sound that waits for its move is stopped when the move does not come**: the table goes away, or another picture comes first.
- **A page in the back plays no card sound**: nobody sees its cards. "Your turn" plays there, on a desktop browser. That is what it is for. A phone stops the sound of a page in the back.
- "Your turn" is not for a turn that is on when the page opens.
- **No sound before the first tap.** A browser allows none before a person tapped or pressed a key. A sound that is asked for before that is dropped. It is not kept for later, so nobody hears an old sound.
- **The first tap can be the tap that starts the game**, and the cards are dealt 0.03 to 0.2 s after it. So the sounds must be ready at that tap:
  - A table fetches the sound files and reads them when it opens, before anybody tapped. A browser allows that; it only allows no sound. (The first version fetched them at the first tap. They were not there in time, and the first deal was silent.)
  - The sound output of a browser needs a moment to start after the first tap: at once in Chrome, 0.05 s in Safari, 0.14 s in Firefox, up to 0.3 s on an iPhone (measured). A sound that is asked for in that moment is given to the output and comes out when it runs, so it is a little late and not lost. This holds for 0.4 s after a tap. If the output has not started by then, what was given to it is stopped: it never comes out at a later tap.
  - **On an iPhone, Safari allows sound from the click of a tap, not from the touch before it.** The sounds listen for the click too. (The first version listened for the touch only: the first tap made no sound possible, and everything was silent until the second tap.)
- **"Game sounds" in the settings turns every sound off**, and stops what plays. It is on at the start. With it off no sound file is fetched, and a tap makes no sound output.
- **The sounds belong to a table.** It turns them on when it opens and off when it is gone. A tap in the lobby or on another page wakes nothing and fetches nothing. A person who tapped before the table opened (in the lobby, or on the switch itself) needs no new tap at the table.
- **The level is low** (0.4 of full, and each sound lower than that): people talk by voice at the same table.
- Each card sound plays a little higher or lower each time, and most have two or three recordings, so no two cards sound the same.
- The card sounds are recorded: parts of "Casino Audio" by Kenney, licence CC0 (`apps/web/src/sound/files/README.md` names every file). They are 9 small MP3 files, 43 KB together, served by the site itself, and fetched when a table opens (not when "Game sounds" is off). "Your turn" has no file: the browser makes the two notes.
- On an iPhone the switch at the side of the phone (silent mode) also silences these sounds. That is the phone, not the site.

In the app: `src/sound/sounds.ts` (the sounds and their rules), `src/screens/table/deal.ts` and `moments/DealScene.tsx` (the deal), `src/screens/table/motion.ts` (a played card, a won trick, a capture, and when a picture sounds), `news` in `FramePlayer.ts` (a picture sounds once), `.trick` in `Table.css` and `.cb-table` in `Charbarg.css` (the travel and the slides).

## The cards in the middle

The cards of a trick in the middle of the cloth were 51 px wide on a phone. The site owner asked for bigger ones, with more overlap, looked at three sizes beside that one, and picked the second (16 December 2026). It is live in Hokm, Shelem and Spades. Charbarg, poker and 21 keep their own cards on the table.

- **A card is `clamp(52px, min(16.5vw, 11vh), 96px)` wide**: 64 px on a phone 390 px wide (51 before), 53 px at 320 px (46 before), 96 px on a desktop of 1440 by 900 px (81 before).
- **The four cards overlap more.** On a phone the box of the trick is 2.2 cards wide (3 before), so the group is about as wide as before and the seats at the sides keep their place. On desktop the cloth is wide: the box is 2.68 cards wide there, and the side cards lie further out.
- **The cards lie in a fixed order, not in the order they were played:** the card of the top seat lowest, then left, then bottom, then right. In that order no card covers the rank and suit in the top-left corner of another one. (Before, the cards lay in the order they were played, and with four cards a quarter of one corner mark was covered.) The order stays inside the trick: a note on the cloth lies over all the cards.
- **The top card lies higher and the bottom card lower when the page has the height**, so more of my partner's card and of my own card shows. The box is 2.3 cards + 8 px high at least, and 2.9 cards + 8 px at most on a phone (`40.5vh - 75px` between them), 2.88 cards + 8 px at most on desktop (`52vh - 186px`). On a short page the box stays low, so my hand keeps its room.
- The side cards lie a little below the middle of the box, clear of the corner mark of the top card.
- The search for the first Hakem uses the same places, so its cards are that size too. There the newest card lies on top, so the ace shows.

Measured in the page with a trick of four cards (16 December 2026). "Room" is the free space between the cards and the parts of a side seat (star, name, small cards); a minus means they overlap. "Up and down" is the free space to the seat of my partner and to my own row.

| | Card | The four cards together | Room to the side seats | Up and down |
|---|---|---|---|---|
| Phone, 390 by 844 px, before | 51 px | 143 by 156 px | 13 to 17 px | 167 and 167 px |
| Phone, 390 by 844 px | 64 px | 150 by 197 px | 7 to 10 px | 146 and 147 px |
| Phone in Safari, 390 by 664 px | 64 px | 150 by 197 px | 7 to 10 px | 56 and 57 px |
| Phone, 320 by 568 px, before | 46 px | 129 by 142 px | -1 to 2 px | 42 and 42 px |
| Phone, 320 by 568 px | 53 px | 123 by 157 px | -3 to 0 px | 34 and 35 px |
| Desktop, 1440 by 900 px, before | 81 px | 228 by 245 px | 139 to 143 px | 86 and 87 px |
| Desktop, 1440 by 900 px | 96 px | 270 by 286 px | 122 to 125 px | 66 and 66 px |
| Desktop, 1280 by 720 px | 79 px | 223 by 193 px | 104 to 108 px | 35 and 35 px |

No name of a seat is cut. The page never scrolls. Every corner mark of a trick shows whole. The sample moments `trick-one`, `trick-two`, `trick-three` and `trick-four` (`/sample/moments/trick-four`) show a trick of one to four cards. In the app: `.trick` in `src/screens/table/Table.css`.

## Measured values

Use these. Do not guess them.

- **Card width on the cloth**: `clamp(46px, min(13vw, 9vh), 84px)`. The cards of a trick in Hokm, Shelem and Spades are wider: see "The cards in the middle".
- **Card width in my hand**: by the layout the person chose, see "The three layouts of my hand". A plain row (the other games, and the 16 cards of the Shelem declarer): `clamp(54px, min(15.5vw, 12vh), 104px)`. On the phone each card shows 72 % of its width or less, and the last card shows fully.
- **Button heights**: 38 px normal, 42 px main action, 44 px in the bottom row of the table, 52 px for a reaction in the phone tray, 40 px for a form choice, 32 px for the language button.
- **Tap areas**: at least 44 px for the speaker button (28 px mark plus 8 px on each side) and the bottom row. The handle is 104 by 32 px.
- **Text boxes** use 16 px text, so Mobile Safari does not zoom in.
- **Safe areas**: the bottom tab bar, the sheets and the bottom of the table screen add `env(safe-area-inset-bottom)`.
- **Table screen height**: `100dvh`, with `100vh` as the fallback.
- **Phone panel**: at most the screen height minus 72 px. It slides in 0.2 s.
- **Timer**: 20 s a turn. The countdown shows for the last 8 s. With no timer a turn ends after 5 minutes, and the countdown shows for the last 60 s.
- **Next hand**: 4 s after the end of a hand, after the 1.6 s of its last trick. Then the deal.
- **A seat is kept** for 120 s after the page of a player is gone.
- **Tabs**: 3 for one table, 5 for the lobby.
- **Slip**: at most 350 px wide on the phone and 400 px on desktop, 2 px above the bottom of the middle (8 px on desktop).
- **Result layer**: 5 px inside the cloth (7 px on desktop), turquoise at 93 %. Its content is at most 400 px wide (440 px on desktop). The large numbers are 44 px.
- **Controls on the cloth**: buttons at least 42 px high, 8 px apart. Quick amounts are 32 px high.
- **Suit stars of the trump choice**: 1.32 times the card width on the cloth.
- **Empty seat**: a dashed star, 38 px (46 px on desktop), with a tap area 5 px larger on each side.
- **Poker**: board card `clamp(38px, 11.5vw, 64px)`, my cards `clamp(46px, 13.5vw, 74px)`, a seat star 30 px (42 px on desktop).
- **21**: my cards are 62, 54, 48 or 42 px wide for one, two, three or four hands. A small card of another seat is 27 px wide.
- **Charbarg**: the cards on the table lie in rows of four. At a table for two they lie in rows of five.
- **Getting-in pages**: the form column is at most 440 px wide. The band is at least 168 px high on the phone.
- **Shout stamp**: `clamp(30px, 9.5vw, 58px)`, weight 900, 2 s.
- **Stamp of a player who left**: letters 10 px (10.5 px in Persian, 11.5 px on desktop), weight 900. The star has 8 px of room on both sides, so the stamp does not lie on the name.
- **Handle fade**: clear (95 %) for 1.6 s, then down to 30 % by 3.2 s.
- **Card laid on the table**: fades in and slides 34 px from its player, in 0.28 s.

**Reduced motion** (`prefers-reduced-motion: reduce`): all animations and transitions are off. The turn outline is still there, as a steady ivory line. The handle is at its faint level. Nothing depends on motion to be understood.

Not measured: colour contrast ratios, the layout of a phone held sideways, and phones narrower than 390 px.

## Mock-only parts

These are in the mockup to show the design. They are not part of the product.

- **The "Mock" tab** at the side and its sheet: the list "New screens and states" that jumps to each state, and the switches for the turn timer, the table art and the emblem gallery. Its yellow dashed look is on purpose, so nobody takes it for design.
- **The entry "Not used · Lost connection, answer A: the game waits"**. It is kept as the record of the answer that was not chosen.
- **Dashed yellow links inside a screen**, such as "Mock: open the link from the email".
- **Words in the address** after `#`, such as `#table/fa/hold` or `#lobby/new/g21`. They exist for screenshots.
- **`phone-preview.html`** and the code in `build.mjs` that makes it.
- **Voice** is scripted. There is no audio. Who "speaks" follows a fixed loop.
- **The Hokm game** is a small script. The three other players are bots that finish the hand. The timer counts only on my turn.
- **The other games** are fixed pictures of one moment each. A few taps work (a bid, a bet, a split, a capture), so the controls can be tried. They do not play a game.
- **The connection states** are fixed pictures. "Try now" only goes to the next picture.
- **All data** is sample data: the members, the tables, the debts, the invites, the chat, the stats, the past hands. The numbers of each game are made to add up.
- **Buttons that only show a message**: Watch, Ask to join, See all games, Play another match, Sit down again, Buy in again. The invite form does not send an email.
- The greeting text is fixed. It does not follow the time of day.
