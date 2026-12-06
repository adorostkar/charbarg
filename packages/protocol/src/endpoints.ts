import type { z } from "zod";
import {
  AdminSettings,
  AskHostResponse,
  ChangePasswordRequest,
  CreateInviteRequest,
  ForgotPasswordRequest,
  GuestCheckResponse,
  GuestJoinRequest,
  InviteCheckResponse,
  InviteResponse,
  InvitesResponse,
  LoginRequest,
  MemberResponse,
  MembersResponse,
  OtherLoginsResponse,
  ResetCheckResponse,
  ResetPasswordRequest,
  SessionResponse,
  SignUpRequest,
  SiteInfo,
  TokenRequest,
  UpdateAdminSettingsRequest,
  UpdateMemberRequest,
  UpdateMeRequest,
  UserResponse,
} from "./account.ts";
import { Empty } from "./common.ts";
import {
  AccountResponse,
  AccountsResponse,
  GameAccountsResponse,
  HistoryResponse,
  LeaderboardResponse,
  MarkPaidRequest,
  StatsResponse,
  TableAccountsResponse,
} from "./records.ts";
import {
  CreateTableRequest,
  InviteMembersRequest,
  InviteMembersResponse,
  SitRequest,
  SwapSeatsRequest,
  TableInviteRequest,
  TablePeopleResponse,
  TableResponse,
  TablesResponse,
} from "./tables.ts";
import { VoiceResponse } from "./voice.ts";

/** One HTTP call: where it is, what it takes and what it gives back. */
export interface Endpoint<
  Request extends z.ZodType | null = z.ZodType | null,
  Response extends z.ZodType = z.ZodType,
> {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** A part that starts with ":" stands for an id. See `fillPath`. */
  path: string;
  /** The JSON body, or `null` if the call has no body. */
  request: Request;
  /** The JSON body of a success. A failure has an `ApiError` body. */
  response: Response;
}

function endpoint<Request extends z.ZodType | null, Response extends z.ZodType>(
  value: Endpoint<Request, Response>,
): Endpoint<Request, Response> {
  return value;
}

/**
 * Every HTTP call of the site. All bodies are JSON. The login is a cookie
 * the server sets, so the browser needs no code for it.
 */
export const API = {
  // ---- Session. These work without a login.
  /** Who am I? `user` is `null` if nobody is logged in. */
  getSession: endpoint({
    method: "GET",
    path: "/api/session",
    request: null,
    response: SessionResponse,
  }),
  login: endpoint({
    method: "POST",
    path: "/api/auth/login",
    request: LoginRequest,
    response: UserResponse,
  }),
  logout: endpoint({
    method: "POST",
    path: "/api/auth/logout",
    request: null,
    response: Empty,
  }),
  /** Check a sign-up link. It does not use the link up. */
  checkInvite: endpoint({
    method: "POST",
    path: "/api/auth/invite/check",
    request: TokenRequest,
    response: InviteCheckResponse,
  }),
  /** Make an account from a sign-up link, and log in. */
  signUp: endpoint({
    method: "POST",
    path: "/api/auth/signup",
    request: SignUpRequest,
    response: UserResponse,
  }),
  /** Ask for a reset email. The reply is the same for every email. */
  forgotPassword: endpoint({
    method: "POST",
    path: "/api/auth/password/forgot",
    request: ForgotPasswordRequest,
    response: Empty,
  }),
  /**
   * Check a reset link. It does not use the link up. A link that is
   * wrong, too old or used gets `invalid_token`, so the page can say so
   * before the person types a new password.
   */
  checkPasswordReset: endpoint({
    method: "POST",
    path: "/api/auth/password/reset/check",
    request: TokenRequest,
    response: ResetCheckResponse,
  }),
  /** Set a new password from a reset link. It logs out all devices. */
  resetPassword: endpoint({
    method: "POST",
    path: "/api/auth/password/reset",
    request: ResetPasswordRequest,
    response: Empty,
  }),
  /** Check a guest link. It does not use the link up. */
  checkGuestInvite: endpoint({
    method: "POST",
    path: "/api/auth/guest/check",
    request: TokenRequest,
    response: GuestCheckResponse,
  }),
  /** Come in as a guest from a guest link. */
  joinAsGuest: endpoint({
    method: "POST",
    path: "/api/auth/guest",
    request: GuestJoinRequest,
    response: UserResponse,
  }),
  /**
   * A guest asks the host of their table for an invite. The host gets
   * an email with the name and the address of the guest. Only a guest
   * can call it, also from the goodbye page after the table closed and
   * the login of the guest ended with it, for 24 hours: the browser
   * still has the cookie, and the server knows it. See `AskHostResponse`.
   */
  askHostForInvite: endpoint({
    method: "POST",
    path: "/api/auth/guest/ask",
    request: null,
    response: AskHostResponse,
  }),

  // ---- For every logged-in person.
  updateMe: endpoint({
    method: "PATCH",
    path: "/api/me",
    request: UpdateMeRequest,
    response: UserResponse,
  }),
  /**
   * Change my password. It takes the password I have now: a wrong one
   * is refused with `wrong_password`, and after 10 tries in 15 minutes
   * with `rate_limited`. After it this login stays, every other login
   * of the account ends, and reset links sent before stop working. Not
   * for guests: they have no password.
   */
  changePassword: endpoint({
    method: "POST",
    path: "/api/me/password",
    request: ChangePasswordRequest,
    response: Empty,
  }),
  /** How many other logins my account has. This one is not counted. */
  getOtherLogins: endpoint({
    method: "GET",
    path: "/api/me/logins",
    request: null,
    response: OtherLoginsResponse,
  }),
  /**
   * Sign out everywhere else: end every other login of my account and
   * close its sockets. This login stays. The answer is the count after
   * it: 0, unless a new login came in at the same moment.
   */
  endOtherLogins: endpoint({
    method: "POST",
    path: "/api/me/logins/end-others",
    request: null,
    response: OtherLoginsResponse,
  }),
  getSite: endpoint({
    method: "GET",
    path: "/api/site",
    request: null,
    response: SiteInfo,
  }),

  // ---- Invites to the site. Not for guests.
  listInvites: endpoint({
    method: "GET",
    path: "/api/invites",
    request: null,
    response: InvitesResponse,
  }),
  createInvite: endpoint({
    method: "POST",
    path: "/api/invites",
    request: CreateInviteRequest,
    response: InviteResponse,
  }),
  /** Take back an invite that was not used yet. */
  revokeInvite: endpoint({
    method: "DELETE",
    path: "/api/invites/:inviteId",
    request: null,
    response: Empty,
  }),

  // ---- Only for the admin.
  getAdminSettings: endpoint({
    method: "GET",
    path: "/api/admin/settings",
    request: null,
    response: AdminSettings,
  }),
  updateAdminSettings: endpoint({
    method: "PATCH",
    path: "/api/admin/settings",
    request: UpdateAdminSettingsRequest,
    response: AdminSettings,
  }),
  /** Everyone with an account. */
  listMembers: endpoint({
    method: "GET",
    path: "/api/admin/members",
    request: null,
    response: MembersResponse,
  }),
  /**
   * Give one member a number of invites of their own, or take it away
   * again. Not for the admin's own account, which has no limit
   * (`bad_request`), and not for a guest (`not_found`).
   */
  updateMember: endpoint({
    method: "PATCH",
    path: "/api/admin/members/:userId",
    request: UpdateMemberRequest,
    response: MemberResponse,
  }),
  /**
   * Renew the invites of one member: their count of used invites
   * starts again from zero, from this moment. Nothing else changes: the
   * people they invited stay members, the invites they sent keep
   * working and stay in their list. The number of the member stays as
   * it is. The same refusals as `updateMember`.
   */
  renewMemberInvites: endpoint({
    method: "POST",
    path: "/api/admin/members/:userId/invites/renew",
    request: null,
    response: MemberResponse,
  }),

  // ---- Tables.
  /** The tables I may see. A guest sees only their one table. */
  listTables: endpoint({
    method: "GET",
    path: "/api/tables",
    request: null,
    response: TablesResponse,
  }),
  /** Open a table. The host gets seat 0. Not for guests. */
  createTable: endpoint({
    method: "POST",
    path: "/api/tables",
    request: CreateTableRequest,
    response: TableResponse,
  }),
  getTable: endpoint({
    method: "GET",
    path: "/api/tables/:tableId",
    request: null,
    response: TableResponse,
  }),
  sitDown: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/sit",
    request: SitRequest,
    response: TableResponse,
  }),
  /** Give up my seat for good. */
  leaveTable: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/leave",
    request: null,
    response: Empty,
  }),
  /**
   * Buy in again at a table with chips. Only a seated person with 0
   * chips may. They get the buy-in of the table and play from the next
   * hand.
   */
  buyIn: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/buy-in",
    request: null,
    response: TableResponse,
  }),
  /** Start the game. See `you.canStart` of the table. */
  startGame: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/start",
    request: null,
    response: Empty,
  }),
  /**
   * Put a bot on an empty seat: the seat asked for, or the first free
   * one. Only the host may, and only at a table of hands (poker) that
   * allows bots. There, bots never sit down by themselves. A bot gives
   * up its seat to a person who sits down when no other seat is free.
   */
  addBot: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/bots",
    request: SitRequest,
    response: TableResponse,
  }),
  /** Take the bot off a seat. Only the host may. */
  removeBot: endpoint({
    method: "DELETE",
    path: "/api/tables/:tableId/bots/:seat",
    request: null,
    response: TableResponse,
  }),
  /**
   * The host makes two seats change places, before a match starts. One
   * of them may be free: then a person moves to that seat. See
   * `you.canArrange` of the table, and `tableSides` for who plays with
   * whom. Everyone at the table gets the new seats at once.
   *
   * Refused: `forbidden` for everyone but the host, `bad_request` at a
   * table of hands (21, poker), for a seat the table does not have, for
   * the same seat twice and for two free seats, `game_in_progress`
   * while a match is in play.
   */
  swapSeats: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/seats/swap",
    request: SwapSeatsRequest,
    response: TableResponse,
  }),
  /**
   * The host mixes all seats at random, before a match starts: the
   * people and the free seats. Every other order of the seats is as
   * likely as the next, and the order never stays as it was. Refused as
   * `swapSeats`.
   */
  shuffleSeats: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/seats/shuffle",
    request: null,
    response: TableResponse,
  }),
  /** Send a table invite by email. See `you.canInvite` of the table. */
  inviteToTable: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/invites",
    request: TableInviteRequest,
    response: Empty,
  }),
  /**
   * The members I can invite to this table, by name, with a mark for
   * who is on the site now. For those who may invite: `you.canInvite`
   * of the table. Others get `forbidden`. Not for guests.
   */
  listTablePeople: endpoint({
    method: "GET",
    path: "/api/tables/:tableId/people",
    request: null,
    response: TablePeopleResponse,
  }),
  /**
   * Invite members to this table by their ids from `listTablePeople`.
   * A member who is on the site is told at once (`invited` on their
   * sockets). A member who is not gets the email of a table invite. The
   * table shows as "you are invited" to them (`you.invited`), and at a
   * private table they may sit down from now on.
   *
   * Refused as a whole, with nothing sent: `forbidden` for a person who
   * may not invite, `not_found` if one id is not a member (a guest, me,
   * nobody), `rate_limited` if these are more invites than I have left
   * in this hour.
   */
  inviteMembers: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/invites/members",
    request: InviteMembersRequest,
    response: InviteMembersResponse,
  }),
  /**
   * Come into the voice of a table. Only for a table with voice, and
   * only for a person who sits at it or has it open. Ask again for
   * every new connection to the voice service.
   */
  joinVoice: endpoint({
    method: "POST",
    path: "/api/tables/:tableId/voice",
    request: null,
    response: VoiceResponse,
  }),

  // ---- Who owes whom. No real money moves: these are records.
  /**
   * My totals and my account with each person. A member also gets who
   * owes whom among the others.
   */
  getAccounts: endpoint({
    method: "GET",
    path: "/api/accounts",
    request: null,
    response: AccountsResponse,
  }),
  /** My account with one person: the games and payments behind it. */
  getAccount: endpoint({
    method: "GET",
    path: "/api/accounts/:userId",
    request: null,
    response: AccountResponse,
  }),
  /** Mark that this person paid me. The reply is the account after it. */
  markPaid: endpoint({
    method: "POST",
    path: "/api/accounts/:userId/payments",
    request: MarkPaidRequest,
    response: AccountResponse,
  }),
  /**
   * What one ended game added to who owes whom. A guest may ask only
   * about a game they played in.
   */
  getGameAccounts: endpoint({
    method: "GET",
    path: "/api/games/:gameId/accounts",
    request: null,
    response: GameAccountsResponse,
  }),
  /**
   * What one closed poker table added to who owes whom, and what each
   * person won or lost there. A guest may ask only about a table they
   * played at.
   */
  getTableAccounts: endpoint({
    method: "GET",
    path: "/api/tables/:tableId/accounts",
    request: null,
    response: TableAccountsResponse,
  }),

  // ---- Game history.
  /** My games that are over, newest first: the newest part of the list. */
  getHistory: endpoint({
    method: "GET",
    path: "/api/history",
    request: null,
    response: HistoryResponse,
  }),
  /** The next part of the list. `before` is the `next` of the last reply. */
  getHistoryBefore: endpoint({
    method: "GET",
    path: "/api/history/before/:before",
    request: null,
    response: HistoryResponse,
  }),

  // ---- Stats and the leaderboard.
  /** My numbers per game, and my best partner. */
  getStats: endpoint({
    method: "GET",
    path: "/api/stats",
    request: null,
    response: StatsResponse,
  }),
  /**
   * The leaderboard of the members. `game` is `all` or one game with a
   * stake: see `LeaderboardFilter`. Not for guests.
   */
  getLeaderboard: endpoint({
    method: "GET",
    path: "/api/leaderboard/:game",
    request: null,
    response: LeaderboardResponse,
  }),
} as const;

/** The WebSocket addresses. See `ws.ts` for the messages. */
export const SOCKETS = {
  lobby: "/api/lobby/ws",
  table: "/api/tables/:tableId/ws",
} as const;

/**
 * The pages that links in emails point to. The server builds the links
 * and the web app serves the pages.
 */
export const WEB_PATHS = {
  signUp: "/join/:token",
  resetPassword: "/reset-password/:token",
  guest: "/guest/:token",
  table: "/tables/:tableId",
} as const;

/** The name of the query part of `inviteFormPath`. */
export const INVITE_ADDRESS_PARAM = "invite";

/**
 * The page where a member invites a person, with the address filled
 * in: the lobby, with its invite form open. There the member chooses:
 * to the site, or to a table. The mail to a host whom a guest asked for
 * an invite links to it: `/?invite=mina%40example.com`.
 */
export function inviteFormPath(email: string): string {
  return `/?${INVITE_ADDRESS_PARAM}=${encodeURIComponent(email)}`;
}

/** Put real values in a path: `fillPath("/a/:id", { id: "7" })` is "/a/7". */
export function fillPath(path: string, params: Record<string, string>): string {
  return path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`no value for :${name}`);
    return encodeURIComponent(value);
  });
}
