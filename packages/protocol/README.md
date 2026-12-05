# @charbarg/protocol

The shared language of the server and the web app.
Both sides import the same shapes, so they cannot drift apart.

It holds, for the HTTP API and for the WebSocket messages:

- [zod](https://zod.dev) schemas, to check data at run time, and
- the TypeScript types that come from them.

A schema and its type have the same name:

```ts
import { API, LoginRequest, fillPath } from "@charbarg/protocol";

const body: LoginRequest = LoginRequest.parse(form);
await fetch(API.login.path, {
  method: API.login.method,
  body: JSON.stringify(body),
});
const url = fillPath(API.sitDown.path, { tableId });
```

## Files

| File               | What is in it                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/common.ts`    | Small shared shapes, and the list of error codes.                                                                                                  |
| `src/games.ts`     | The game ids, the table rules per game, the six reactions.                                                                                         |
| `src/account.ts`   | Login, sign-up, invites, password reset, guests, site settings.                                                                                    |
| `src/tables.ts`    | The new-table form and a table as the lobby shows it.                                                                                              |
| `src/records.ts`   | Who owes whom: my accounts, the lines behind them, mark as paid, the slip of a game and of a poker table. Game history, stats and the leaderboard. |
| `src/voice.ts`     | Voice at a table: who may talk, who may listen, and the reply that lets a page in.                                                                 |
| `src/endpoints.ts` | `API`: every HTTP call with its method, path, request and reply. Also the socket addresses and the pages that email links point to.                |
| `src/ws.ts`        | The messages of the lobby socket and of a table socket.                                                                                            |

## Rules

- All HTTP bodies are JSON. A call that fails has the status of the problem
  (400, 401, 403, 404, 409, 429, 500 or 502) and an `ApiError` body with a `code`.
- The login is a cookie that the server sets. The browser code does not touch it.
- Times are numbers: milliseconds since 1970.
- Money is a whole number of the smallest unit of the site currency.
  `SiteInfo.currency.decimals` says how many decimals to show.
- A game view, a game event and a game action are `unknown` here.
  Their real types come from the game in `@charbarg/engine`.
- The settings of a game (`options` of a table) are plain JSON here.
  The server checks them against the game. A game with no settings has `{}`.
- A view is made for one connection. It never holds the hidden cards of
  another player. A person who watches gets the spectator view.
