import type { ErrorCode } from "@charbarg/protocol";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  rate_limited: 429,
  invalid_credentials: 401,
  wrong_password: 403,
  invalid_token: 400,
  invite_limit_reached: 409,
  already_member: 409,
  already_invited: 409,
  name_taken: 409,
  already_seated: 409,
  seat_taken: 409,
  table_full: 409,
  table_closed: 409,
  game_in_progress: 409,
  not_enough_players: 409,
  not_seated: 409,
  game_unavailable: 409,
  illegal_action: 409,
  stale_action: 409,
  more_than_owed: 409,
  mail_failed: 502,
  internal: 500,
};

/** A refusal the client may see. Anything else thrown is a bug. */
export class ApiFailure extends Error {
  override name = "ApiFailure";
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string = code) {
    super(message);
    this.code = code;
  }

  get status(): number {
    return STATUS[this.code];
  }
}
