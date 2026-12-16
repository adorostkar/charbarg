import type {
  GameMessage,
  InvitesResponse,
  Me,
  PreferenceChanges,
  Reaction,
  ReactionServerMessage,
  TableInfo,
} from "@charbarg/protocol";
import type { InviteDraft } from "../lobby/InviteForm.tsx";
import type { TableMembers } from "../lobby/MemberPicker.tsx";
import type { Debt } from "../lobby/lobby.ts";
import type { ArrangeSeats } from "./arrange.ts";
import type { AwayEnd } from "./moments/AwayEnd.tsx";
import type { ChatLine } from "./Chat.tsx";

/*
 * What the page of a table gives to the screen of a game. Every game has
 * the same frame around its cloth (`TableShell`), so every screen takes
 * the same props. The page picks the screen by the game of the table.
 */

/**
 * Voice at the table, as the voice layer reports it. Seats are table seats.
 * `null` in place of this means the table has no voice.
 */
export interface TableVoice {
  micOn: boolean;
  /** The seats that talk right now. */
  talking: readonly number[];
  /** The seats I muted. This is for me only. */
  muted: readonly number[];
  /**
   * A person who watches hears the table. `false`: they turned the
   * sound off. Left out means on.
   */
  soundOn?: boolean;
  /**
   * A short line about voice, in the language of the person: voice is
   * not there, it connects, the microphone did not open. Left out when
   * all is well.
   */
  note?: string;
  /**
   * `false` while voice cannot be used. The Mic and Sound buttons look
   * dimmed then. A tap on them still works: it tells the person why.
   * Left out means that voice can be used.
   */
  usable?: boolean;
}

/** How a game ended: the `gameOver` message, with what the server says about it. */
export interface GameEnd {
  reason: "finished" | "player_left" | "table_closed";
  /**
   * What this game added to who owes whom, as the server says it.
   * `null` when it is not known.
   */
  debts: readonly Debt[] | null;
  /**
   * The name of the player who left, when the game ended because of that.
   * `null` when it is not known.
   */
  leftBy: string | null;
}

/** What the frame around the cloth shows and sends out, for every game. */
export interface TableShellProps {
  me: Me;
  table: TableInfo;
  chat: readonly ChatLine[];
  /** The last reaction that was sent at the table. */
  reaction: ReactionServerMessage | null;
  voice: TableVoice | null;
  onSendChat: (text: string) => void;
  onReact: (reaction: Reaction) => void;
  onToggleMic: () => void;
  /**
   * A person who watches turns the sound of the table on or off.
   * Without it they get no switch.
   */
  onToggleSound?: () => void;
  /** Mute or unmute the player at a table seat, for me only. */
  onToggleMute: (tableSeat: number) => void;
  /** Invite someone by email. A refusal is thrown and shown in the form. */
  onSendInvite: (invite: InviteDraft) => void | Promise<void>;
  /**
   * My invites to the site. With none left, the invite sheet says so
   * and invites to this table only. Left out or not known: the sheet
   * offers both, and the server refuses what I may not send.
   */
  invites?: InvitesResponse | null;
  /**
   * The members of the site, to choose from in the invite sheet. Left
   * out or `null`: the sheet invites by email only, as for a guest.
   */
  members?: TableMembers | null;
  /**
   * I opened this table with "Open and invite": the invite sheet is
   * open when the table shows, if I may invite here.
   */
  inviteAtStart?: boolean;
  /**
   * The host arranges the seats: two seats change places, or all are
   * mixed. The frame offers it only while the server says I may
   * (`you.canArrange`). Left out or `null`: this page cannot.
   */
  arrange?: ArrangeSeats | null;
  /** Start the game. The button is dimmed until the server says I may. */
  onStart: () => void;
  /** Put bots in the empty seats, before the game. `null` hides the button. */
  onFillBots: (() => void) | null;
  /** Take a seat. `null` when I sit already or may not sit. */
  onSit: (() => void) | null;
  /**
   * The table where I sit now, when a bot plays for me at this one and
   * that is why I cannot take my seat back here.
   */
  otherTable?: { id: string; name: string } | null;
  /**
   * The address the invite of a guest was sent to, when the page knows
   * it. What a guest wins or loses is kept under it.
   */
  guestEmail?: string | null;
  /**
   * Change my name. Only a guest gets it at the table: a guest has no
   * account page. A refusal is thrown, such as `name_taken`.
   */
  onRename?: (name: string) => Promise<void>;
  /**
   * A match of mine ended while I was away too long, at a table with no
   * bots. The frame lays a layer over the table before a game.
   */
  awayEnd?: AwayEnd | null;
  /**
   * How long the server keeps the seat of a person with no connection,
   * in seconds (`SiteInfo.seatGraceSeconds`). Left out means 120.
   */
  seatGraceSeconds?: number;
  /**
   * How long a turn may take at a table with no turn timer, in seconds
   * (`SiteInfo.idleTurnSeconds`). After it the server plays for the
   * person. Left out means 300.
   */
  idleTurnSeconds?: number;
  /** Try to connect again now, while my connection is lost. */
  onRetry?: () => void;
  /**
   * The server closed the connection of this page, because I have the
   * table open in too many other tabs. The frame says so in a layer
   * over the cloth, in place of "Connection lost". This connects again
   * here. `null` or left out: it is not so.
   */
  elsewhere?: (() => void) | null;
  /** Give up my seat, after I said yes to "Leave the table?". */
  onLeave: () => void;
  /**
   * Change my switches for play: the sounds of the game, and auto-play
   * (`me.preferences`). With it the frame has a place "Settings". A
   * failure is thrown, and `me` then has the old value again.
   */
  onSetPreferences?: (changes: PreferenceChanges) => Promise<void>;
}

/**
 * What the screen of a game takes from the page of its table.
 * The screen knows the types of the view and the actions of its game.
 */
export interface TableScreenProps extends TableShellProps {
  /**
   * The newest step of the game in play, as the socket sent it. After
   * the game is over it stays, so the screen can show how it ended.
   * `null` when no game is in play: the table before a game.
   */
  game: GameMessage | null;
  /** The connection to the server is open. */
  connected: boolean;
  /** How the game ended, once it is over. */
  end: GameEnd | null;
  /** Send one action of the game. */
  onAction: (action: unknown) => void;
  /** Put the finished game away and go back to the table before a game. */
  onPlayAgain: () => void;
  /** Open the page of who owes whom. */
  onSeeAccounts: () => void;
}
