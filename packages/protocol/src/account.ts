import { z } from "zod";
import {
  DisplayName,
  Email,
  Id,
  Locale,
  NewPassword,
  PublicUser,
  Timestamp,
  Token,
} from "./common.ts";
import { GameId } from "./games.ts";
import { TablePublic } from "./tables.ts";

/**
 * - `admin`: the first account. It changes the site settings.
 * - `member`: a person who signed up from an invite.
 * - `guest`: a person with no account, invited to one table by email.
 */
export const Role = z.enum(["admin", "member", "guest"]);
export type Role = z.infer<typeof Role>;

/**
 * How a person wants the cards in their hand to lie.
 * - `big`: bigger cards in one row.
 * - `fan`: the cards in an arc, like a hand of cards.
 * - `rows`: two rows when the hand has more than 9 cards.
 */
export const HAND_LAYOUTS = ["big", "fan", "rows"] as const;
export const HandLayout = z.enum(HAND_LAYOUTS);
export type HandLayout = z.infer<typeof HandLayout>;

/**
 * What a person sets for their own page: switches and choices. They are
 * kept with the person, so they are the same on every device and in the
 * next game. Only the page of the person uses them: the server does not
 * act on them, and nobody else sees them.
 *
 * To add one: add it here and in `DEFAULT_PREFERENCES`. The database
 * needs no change.
 */
export const Preferences = z.object({
  /** Play the sounds of the game, such as a card that is dealt. */
  sounds: z.boolean(),
  /** Play my card for me when I can play only one card. */
  autoPlay: z.boolean(),
  /** How the cards in my hand lie. */
  handLayout: HandLayout,
});
export type Preferences = z.infer<typeof Preferences>;

/** What each setting is until the person changes it. */
export const DEFAULT_PREFERENCES: Preferences = {
  sounds: true,
  autoPlay: false,
  handLayout: "rows",
};

/** The person who is logged in, as they see themselves. */
export const Me = z.object({
  id: Id,
  name: z.string(),
  /** `null` for a guest. */
  email: z.string().nullable(),
  role: Role,
  locale: Locale,
  /** Every setting, with its starting value if the person never set it. */
  preferences: Preferences,
  /** The one table a guest may use. `null` for admin and members. */
  guestTableId: Id.nullable(),
});
export type Me = z.infer<typeof Me>;

export const SessionResponse = z.object({ user: Me.nullable() });
export type SessionResponse = z.infer<typeof SessionResponse>;

export const UserResponse = z.object({ user: Me });
export type UserResponse = z.infer<typeof UserResponse>;

export const LoginRequest = z.object({
  email: Email,
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Ask what a link from an email is for, before the form is shown. */
export const TokenRequest = z.object({ token: Token });
export type TokenRequest = z.infer<typeof TokenRequest>;

export const InviteCheckResponse = z.object({
  /** The email the invite was sent to. The new account gets this email. */
  email: z.string(),
  /** The name of the member who sent the invite. */
  invitedBy: z.string(),
});
export type InviteCheckResponse = z.infer<typeof InviteCheckResponse>;

export const SignUpRequest = z.object({
  token: Token,
  name: DisplayName,
  password: NewPassword,
  locale: Locale,
});
export type SignUpRequest = z.infer<typeof SignUpRequest>;

export const ForgotPasswordRequest = z.object({ email: Email });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

/** What the "set a new password" page shows before the form. */
export const ResetCheckResponse = z.object({
  /** The email of the account the link is for. */
  email: z.string(),
  /** When the link stops working. */
  expiresAt: Timestamp,
});
export type ResetCheckResponse = z.infer<typeof ResetCheckResponse>;

export const ResetPasswordRequest = z.object({
  token: Token,
  password: NewPassword,
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

/**
 * How many other logins my account has: other browsers and devices
 * where I am logged in now. This login is not counted.
 */
export const OtherLoginsResponse = z.object({
  others: z.int().nonnegative(),
});
export type OtherLoginsResponse = z.infer<typeof OtherLoginsResponse>;

/** Change my password while I am logged in. */
export const ChangePasswordRequest = z.object({
  /** The password I have now. */
  currentPassword: z.string().min(1).max(200),
  newPassword: NewPassword,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

/**
 * Settings to change. Send only the ones that change: the others stay
 * as they are. A name that is not a setting is refused.
 */
export const PreferenceChanges = Preferences.partial().strict();
export type PreferenceChanges = z.infer<typeof PreferenceChanges>;

export const UpdateMeRequest = z.object({
  name: DisplayName.optional(),
  locale: Locale.optional(),
  preferences: PreferenceChanges.optional(),
});
export type UpdateMeRequest = z.infer<typeof UpdateMeRequest>;

/** What a guest link leads to. */
export const GuestCheckResponse = z.object({
  /**
   * The address the invite was sent to. The guest cannot change it: what
   * the guest wins or loses is kept under this address.
   */
  email: z.string(),
  /**
   * The table as the guest will see it after joining: the game, the name,
   * the host, the stake, voice, the seats.
   */
  table: TablePublic,
  /** The name of the person who sent the invite. */
  invitedBy: z.string(),
});
export type GuestCheckResponse = z.infer<typeof GuestCheckResponse>;

export const GuestJoinRequest = z.object({
  token: Token,
  name: DisplayName,
  locale: Locale,
});
export type GuestJoinRequest = z.infer<typeof GuestJoinRequest>;

/** The answer to a guest who asked the host of their table for an invite. */
export const AskHostResponse = z.object({
  /**
   * `true`: the host got an email now. `false`: this guest asked this
   * host before in the last 24 hours, and no second email went out.
   */
  sent: z.boolean(),
});
export type AskHostResponse = z.infer<typeof AskHostResponse>;

/** How many invites the list of `listInvites` holds at the most. */
export const INVITES_LIST_LENGTH = 20;

/**
 * An invite that ended leaves the list this many days after it ended,
 * and the server deletes it then.
 */
export const INVITE_KEPT_DAYS = 30;

/**
 * What became of an invite.
 * - `waiting`: sent, and not used yet. The link works.
 * - `joined`: the person came in: made an account, or came in as a
 *   guest.
 * - `played`: the person joined and also had a seat in a game. For an
 *   invite to the site: in any game. For a guest: in a game at the
 *   table of the invite.
 * - `expired`: the link ran out unused, or its table closed first.
 * - `revoked`: the sender took it back.
 */
export const SENT_INVITE_STATES = [
  "waiting",
  "joined",
  "played",
  "expired",
  "revoked",
] as const;

/** An invite as its sender sees it. */
export const SentInvite = z.object({
  id: Id,
  /**
   * - `site`: an invite to join the site.
   * - `guest`: an invite to one table, for a person with no account.
   */
  kind: z.enum(["site", "guest"]),
  email: z.string(),
  /** The name of the table of a guest invite. `null` for `site`. */
  table: z.string().nullable(),
  status: z.enum(SENT_INVITE_STATES),
  sentAt: Timestamp,
  /** When the link stops working, or stopped. */
  expiresAt: Timestamp,
});
export type SentInvite = z.infer<typeof SentInvite>;

/** The most that the number of invites of the site or of a member can be. */
export const INVITE_LIMIT_MAX = 1000;

/**
 * The invites to the site of one person: how many they may send, how
 * many they used, and how many are left. Guest invites to a table are
 * not counted here: they have no number.
 */
export const InviteAllowance = z.object({
  /**
   * The number that holds for this person now: their own number if the
   * admin gave them one, else the number of the site. `null`: no limit.
   * Only the admin has no limit.
   */
  limit: z.int().nonnegative().nullable(),
  /**
   * The number the admin gave this person alone. `null`: none, and the
   * number of the site holds for them. 0: this person cannot invite to
   * the site. Always `null` for the admin.
   */
  own: z.int().min(0).max(INVITE_LIMIT_MAX).nullable(),
  /**
   * What counts against the number: the invites to the site that wait,
   * and the members who joined from one. Expired and revoked ones are
   * free again. Only what was sent since the last renew counts.
   */
  used: z.int().nonnegative(),
  /**
   * How many more the person can send: `limit` minus `used`, and never
   * below 0. It is 0 when the admin made the number smaller than what
   * the person used: nothing is taken back, they only cannot send
   * more. `null`: no limit.
   */
  left: z.int().nonnegative().nullable(),
  /**
   * When the admin last renewed the invites of this person: `used`
   * started again from zero then. `null`: never.
   */
  renewedAt: Timestamp.nullable(),
});
export type InviteAllowance = z.infer<typeof InviteAllowance>;

/**
 * The invites I sent, and how many I have left.
 *
 * The list is short on purpose. It holds the invites to the site and
 * the guest invites to tables, and no invite that ended more than
 * `INVITE_KEPT_DAYS` days ago: when the person joined, when it was taken
 * back, when its link ran out or its table closed. An invite of a
 * member to a table is not in it.
 */
export const InvitesResponse = z.object({
  /** Newest first, `INVITES_LIST_LENGTH` at the most. */
  invites: z.array(SentInvite),
  /** How many invites the whole list has. `invites` may hold fewer. */
  total: z.int().nonnegative(),
  /** The same, by kind: for a line like "4 site invites sent". */
  counts: z.object({
    site: z.int().nonnegative(),
    guest: z.int().nonnegative(),
  }),
  /** My invites to the site: my number, what I used, what is left. */
  allowance: InviteAllowance,
  /** The same as `allowance.limit`. */
  limit: z.int().nonnegative().nullable(),
  /** The same as `allowance.used`. */
  used: z.int().nonnegative(),
});
export type InvitesResponse = z.infer<typeof InvitesResponse>;

export const CreateInviteRequest = z.object({
  email: Email,
  /** The language of the email. The default is the language of the sender. */
  locale: Locale.optional(),
});
export type CreateInviteRequest = z.infer<typeof CreateInviteRequest>;

export const InviteResponse = z.object({ invite: SentInvite });
export type InviteResponse = z.infer<typeof InviteResponse>;

/** A currency code of three capital letters, such as EUR. */
export const CurrencyCode = z.string().regex(/^[A-Z]{3}$/);

/** What every logged-in person may know about the site. */
export const SiteInfo = z.object({
  /**
   * The one currency of the site. All amounts are whole numbers of the
   * smallest unit: with 2 decimals, 2000 means 20.00.
   */
  currency: z.object({ code: CurrencyCode, decimals: z.int().min(0).max(4) }),
  /** The games this server can host now. */
  games: z.array(GameId),
  /**
   * Does this site have voice at the tables? It says what the site is
   * set up for, not whether the voice service answers at this moment.
   * On a site without voice a new table never has voice: the server
   * stores `voice: false`, whatever the form sent.
   */
  voice: z.boolean(),
  /**
   * How long the seat of a person who is away is kept, in seconds. A
   * page whose own connection is lost counts down from this. For the
   * seat of another person, the table tells the exact time: `keptUntil`.
   */
  seatGraceSeconds: z.number().positive(),
  /**
   * At a table with no turn timer: how long a person may take for one
   * turn while other people wait, in seconds. After it the server plays
   * for the person, and says so in `timedOut`. So nobody can hold a
   * game for ever. The game message tells the exact time for each turn:
   * `deadline`.
   */
  idleTurnSeconds: z.number().positive(),
});
export type SiteInfo = z.infer<typeof SiteInfo>;

/** The settings only the admin may read and change. */
export const AdminSettings = z.object({
  currency: CurrencyCode,
  /**
   * How many invites to the site one member may have, if the admin gave
   * that member no number of their own. The admin has no limit.
   */
  inviteLimit: z.int().min(0).max(INVITE_LIMIT_MAX),
});
export type AdminSettings = z.infer<typeof AdminSettings>;

/** One account, as the admin sees it in the list of members. */
export const Member = z.object({
  id: Id,
  name: z.string(),
  email: z.string(),
  role: z.enum(["admin", "member"]),
  joinedAt: Timestamp,
  /** `null` for the admin, who was not invited. */
  invitedBy: PublicUser.nullable(),
  /** The invites to the site of this person. */
  allowance: InviteAllowance,
  /** The same as `allowance.used`. */
  invitesUsed: z.int().nonnegative(),
});
export type Member = z.infer<typeof Member>;

/** One member, after the admin changed something about them. */
export const MemberResponse = z.object({ member: Member });
export type MemberResponse = z.infer<typeof MemberResponse>;

/** What the admin may change about one member. */
export const UpdateMemberRequest = z.object({
  /**
   * The number of invites to the site of this member alone. `null`
   * takes it away again: the number of the site holds for them. 0: the
   * member cannot invite to the site.
   */
  inviteLimit: z.int().min(0).max(INVITE_LIMIT_MAX).nullable(),
});
export type UpdateMemberRequest = z.infer<typeof UpdateMemberRequest>;

export const MembersResponse = z.object({
  /** In the order they joined. Guests are not in the list. */
  members: z.array(Member),
});
export type MembersResponse = z.infer<typeof MembersResponse>;

export const UpdateAdminSettingsRequest = AdminSettings.partial();
export type UpdateAdminSettingsRequest = z.infer<
  typeof UpdateAdminSettingsRequest
>;
