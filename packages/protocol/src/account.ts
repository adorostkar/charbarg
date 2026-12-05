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

/** The person who is logged in, as they see themselves. */
export const Me = z.object({
  id: Id,
  name: z.string(),
  /** `null` for a guest. */
  email: z.string().nullable(),
  role: Role,
  locale: Locale,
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

export const UpdateMeRequest = z.object({
  name: DisplayName.optional(),
  locale: Locale.optional(),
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

/** An invite to join the site, as its sender sees it. */
export const SiteInvite = z.object({
  id: Id,
  email: z.string(),
  status: z.enum(["pending", "accepted", "expired", "revoked"]),
  createdAt: Timestamp,
  expiresAt: Timestamp,
});
export type SiteInvite = z.infer<typeof SiteInvite>;

export const InvitesResponse = z.object({
  /** Newest first. */
  invites: z.array(SiteInvite),
  /** How many invites this person may have. `null` means no limit. */
  limit: z.int().nonnegative().nullable(),
  /** Pending and accepted invites. Expired and revoked ones are free again. */
  used: z.int().nonnegative(),
});
export type InvitesResponse = z.infer<typeof InvitesResponse>;

export const CreateInviteRequest = z.object({
  email: Email,
  /** The language of the email. The default is the language of the sender. */
  locale: Locale.optional(),
});
export type CreateInviteRequest = z.infer<typeof CreateInviteRequest>;

export const InviteResponse = z.object({ invite: SiteInvite });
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
  /** How many invites one member may have. The admin has no limit. */
  inviteLimit: z.int().min(0).max(1000),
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
  /** Pending and accepted invites, as in `InvitesResponse.used`. */
  invitesUsed: z.int().nonnegative(),
});
export type Member = z.infer<typeof Member>;

export const MembersResponse = z.object({
  /** In the order they joined. Guests are not in the list. */
  members: z.array(Member),
});
export type MembersResponse = z.infer<typeof MembersResponse>;

export const UpdateAdminSettingsRequest = AdminSettings.partial();
export type UpdateAdminSettingsRequest = z.infer<
  typeof UpdateAdminSettingsRequest
>;
