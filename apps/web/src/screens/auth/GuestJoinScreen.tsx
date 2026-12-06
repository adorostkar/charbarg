import { HOKM_POINTS_TO_WIN } from "@charbarg/engine";
import {
  DisplayName,
  GAME_RULES,
  type GuestCheckResponse,
  type TablePublic,
} from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { ContextBox } from "../../ui/ContextBox.tsx";
import { FormResult, TextField } from "../../ui/Field.tsx";
import { Emblem } from "../../ui/Icon.tsx";
import { termsLine, useGameTerms } from "../lobby/TableRow.tsx";
import { AuthLayout, AuthLinks, HaveAccount } from "./AuthLayout.tsx";

/** Come in as a guest of one table, from the link in a table invite. */
export function GuestJoinScreen(props: {
  /** The table of the invite, and who sent it. */
  invite: GuestCheckResponse;
  onJoin: (name: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const { table, invitedBy } = props.invite;
  const [name, setName] = useState("");
  const { busy, error, setError, run } = useSubmit();
  // The server gives a name to one person only. That refusal is about
  // the name box, so it stands there and not under the button.
  const nameTaken = error === "err_name_taken";
  const terms = useTerms(table);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const shown = DisplayName.safeParse(name);
    if (!shown.success) return setError("a_nameNeed");
    void run(() => props.onJoin(shown.data));
  };

  return (
    <AuthLayout>
      <h1>{t("a_guest")}</h1>
      <ContextBox
        mark={<Emblem game={table.game} />}
        title={t("a_gBy", invitedBy, t(`g_${table.game}`))}
      >
        <span>
          {table.name} · {t("host", table.host.name)}
        </span>
        {terms.length > 0 && <span>{termsLine(terms)}</span>}
      </ContextBox>
      <form onSubmit={submit} noValidate>
        <TextField
          label={t("a_name")}
          name="name"
          autoComplete="name"
          maxLength={40}
          hint={t("a_nameHint")}
          error={nameTaken ? t("err_name_taken") : undefined}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label={t("email")}
          type="email"
          name="email"
          dir="ltr"
          readOnly
          hint={t("a_gDebt")}
          value={props.invite.email}
        />
        <p className="note">{t("a_gText")}</p>
        <Button kind="main" type="submit" busy={busy}>
          {t("a_gJoin")}
        </Button>
        <FormResult bad>{error && !nameTaken && t(error)}</FormResult>
      </form>
      <AuthLinks>
        <HaveAccount />
      </AuthLinks>
    </AuthLayout>
  );
}

/**
 * What is played for at the table, in short parts: the points that win
 * the match, the stake, the settings of the game that are not the
 * usual ones, and voice.
 */
function useTerms(table: TablePublic): string[] {
  const { t, money } = useI18n();
  const gameTerms = useGameTerms()(table);
  const terms: string[] = [];
  // Only Hokm has a fixed number of points here.
  if (table.game === "hokm") terms.push(t("a_gMatch", HOKM_POINTS_TO_WIN));
  const { stake } = GAME_RULES[table.game];
  if (stake === "buy-in") terms.push(t("buyin", money(table.stake)));
  else if (stake === "match") {
    terms.push(
      table.stake > 0 ? t("a_gStake", money(table.stake)) : t("noStake"),
    );
  }
  terms.push(...gameTerms);
  if (table.voice) terms.push(t("a_gVoice"));
  return terms;
}
