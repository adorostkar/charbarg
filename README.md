# Charbarg

Charbarg is a private website where friends play card games online.
You can join only with an invite. It runs on your own server.

## The games

| Game     | Players         | What it is                                             |
| -------- | --------------- | ------------------------------------------------------ |
| Hokm     | 4, in two teams | Tricks. The Hakem chooses the trump suit.              |
| Shelem   | 4, in two teams | Bidding, then tricks for points.                       |
| Spades   | 4, in two teams | Bids and tricks. Spades are always trump.              |
| Charbarg | 2 to 4          | Take cards from the table with the cards in your hand. |
| 21       | 1 to 5          | Blackjack against the dealer, with chips, for fun.     |
| Poker    | 2 to 9          | No-Limit Hold’em, Pot-Limit Omaha and Five-Card Draw.  |

Around the games:

- A table can have bots in the empty seats, people who watch, a chat,
  and a turn timer.
- Friends with no account can come in as guests of one table, with a
  link by email.
- A table can have voice, if the server has it turned on.
- The site keeps the stats, and a count of who owes whom. No real money
  moves on the site.
- It is in English and in Persian, for the phone and for the desktop.

## Run it for development

You need Node.js 24.7 or newer.

```sh
npm install
npm run cli -w @charbarg/server -- create-admin --email you@example.com --name "Your name"
npm run dev
```

- `create-admin` is needed once. It makes the first account, the admin,
  and asks for a password. Everyone else joins by invite.
- `npm run dev` starts the server and the web app together. Open
  `http://localhost:5173` and sign in.
- No mail is sent in development. Each mail is a file in
  `apps/server/data/mail/`. Open the newest one to follow an invite.

## Check your work

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

The checks in a real browser are apart from these. They use Playwright
and take three to five minutes:

```sh
npx playwright install chromium
npm run e2e -w @charbarg/web
```

There are more of them: whole matches, and voice. See "Check it in a
real browser" in the [README of the web app](apps/web/README.md).

## The parts

| Folder               | What it is                                                                               |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `packages/engine/`   | The rules of the games. It knows nothing about the web.                                  |
| `packages/protocol/` | What the server and the web app say to each other. [README](packages/protocol/README.md) |
| `apps/server/`       | The server: accounts, tables, live play, records. [README](apps/server/README.md)        |
| `apps/web/`          | The website. [README](apps/web/README.md)                                                |
| `design/tilework/`   | The design. `DESIGN.md` there has the rules.                                             |
| `deploy/`, `docs/`   | What you need to run it on a server.                                                     |

## Put it on a server

Charbarg runs with Docker behind your own nginx. The guide is
[docs/deploy.md](docs/deploy.md). It goes from an empty Ubuntu machine
to the first sign-in.
