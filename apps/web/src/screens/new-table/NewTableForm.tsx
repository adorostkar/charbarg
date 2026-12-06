import {
  DEFAULT_TURN_SECONDS,
  type CreateTableRequest,
  type GameId,
} from "@charbarg/protocol";
import { durationWords, IDLE_TURN_SECONDS } from "../table/tableTimes.tsx";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import { currencyLabel, currencyName } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { FieldGroup, TextField } from "../../ui/Field.tsx";
import { Segmented, Tiles } from "../../ui/Pickers.tsx";
import { shuffleChoices } from "../lobby/lobby.ts";
import {
  blindsOf,
  fieldsFor,
  seatChoices,
  seatsOf,
  shuffleLevelOf,
  startDraft,
  toRequest,
  withGame,
  type NewTableDraft,
} from "./newTable.ts";

/**
 * The form that opens a new table. It goes inside a sheet.
 *
 * The fields follow the game: only poker has variants, a 21 table asks
 * for no bots and no stake, and Hokm and Shelem ask how much the cards
 * are shuffled. `onCreate` gets the request in the shape
 * the server takes.
 *
 * The form ends in two ways: "Open the table", and "Open and invite",
 * which opens the table with its invite sheet.
 */
export function NewTableForm(props: {
  /** The games to choose from, in the order to show them. */
  games: readonly GameId[];
  /** The name of the person who opens the table, for the default name. */
  ownerName: string;
  /**
   * The site has voice. On a site without it the form has no choice of
   * voice, and the table opens without. Left out means it has.
   */
  voice?: boolean;
  /**
   * How long a turn may take at a table with no turn timer, in seconds
   * (`SiteInfo.idleTurnSeconds`). The form says it under the timer.
   * Left out means 300.
   */
  idleTurnSeconds?: number;
  /**
   * Open the table. If it throws, the form shows the text of the refusal.
   * `invite`: the person pressed "Open and invite". They want to choose
   * who to invite as the next step.
   */
  onCreate: (
    request: CreateTableRequest,
    invite: boolean,
  ) => void | Promise<void>;
  onCancel: () => void;
}) {
  const { t, num, lang, currency } = useI18n();
  const defaultName = t("nt_nameDefault", props.ownerName);
  const [draft, setDraft] = useState<NewTableDraft>(() => ({
    ...startDraft(props.games),
    name: defaultName,
  }));
  const set = (change: Partial<NewTableDraft>) =>
    setDraft((old) => ({ ...old, ...change }));
  const fields = fieldsFor(draft.game);
  const seats = seatChoices(draft);
  const shuffles = shuffleChoices(draft.game);
  const siteVoice = props.voice !== false;

  const { busy, error, setError, run } = useSubmit();

  const create = (invite: boolean) => {
    if (draft.game === "poker" && blindsOf(draft) === null) {
      return setError("nt_blindsBad");
    }
    const request = toRequest(draft, currency, defaultName);
    void run(() =>
      props.onCreate(
        siteVoice ? request : { ...request, voice: false },
        invite,
      ),
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create(false);
  };

  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup label={t("nt_game")}>
        <Tiles
          value={draft.game}
          onChange={(game) => setDraft((old) => withGame(old, game))}
          emblem={(game) => game}
          options={props.games.map((game) => ({
            value: game,
            label: t(`g_${game}`),
          }))}
        />
      </FieldGroup>

      {fields.variants.length > 0 && (
        <FieldGroup label={t("nt_variant")}>
          <Tiles
            small
            value={draft.variant ?? ""}
            onChange={(variant) => set({ variant })}
            options={fields.variants.map((variant) => ({
              value: variant,
              label: t(`v_${variant}` as "v_holdem"),
            }))}
          />
        </FieldGroup>
      )}

      {/* Some games can have more or fewer seats. */}
      {seats.length > 1 && (
        <FieldGroup label={t("nt_seats")}>
          <Segmented
            value={String(seatsOf(draft))}
            onChange={(value) => set({ seats: Number(value) })}
            options={seats.map((count) => ({
              value: String(count),
              label: num(count),
            }))}
          />
        </FieldGroup>
      )}

      {/* The settings of one game show only when that game is chosen. */}
      {draft.game === "shelem" && (
        <>
          <FieldGroup label={t("nt_shStrict")}>
            <Segmented
              value={draft.shelemStrict ? "bid" : "made"}
              onChange={(value) => set({ shelemStrict: value === "bid" })}
              options={[
                { value: "made", label: t("nt_shStrict0") },
                { value: "bid", label: t("nt_shStrict1") },
              ]}
            />
          </FieldGroup>
          <FieldGroup label={t("nt_shTriple")} hint={t("nt_shHint")}>
            <Segmented
              value={draft.shelemTriple ? "triple" : "double"}
              onChange={(value) => set({ shelemTriple: value === "triple" })}
              options={[
                { value: "triple", label: t("nt_shTriple1") },
                { value: "double", label: t("nt_shTriple0") },
              ]}
            />
          </FieldGroup>
        </>
      )}
      {/* Hokm and Shelem: how much the cards are shuffled before a deal.
          Hokm has two levels, Shelem three. */}
      {shuffles.length > 0 && (
        <FieldGroup
          label={t("nt_shuffle")}
          hint={t(
            draft.game === "hokm" ? "nt_shuffleHokm" : "nt_shuffleShelem",
          )}
        >
          <Segmented
            value={shuffleLevelOf(draft)}
            onChange={(shuffle) => set({ shuffle })}
            options={shuffles.map((level) => ({
              value: level,
              label: t(`shuffle_${level}`),
            }))}
          />
        </FieldGroup>
      )}
      {draft.game === "poker" && (
        <div className="field-pair">
          <TextField
            label={t("nt_sb")}
            name="smallBlind"
            dir="ltr"
            inputMode="numeric"
            value={draft.smallBlindText}
            onChange={(event) => set({ smallBlindText: event.target.value })}
            autoComplete="off"
          />
          <TextField
            label={t("nt_bb")}
            name="bigBlind"
            dir="ltr"
            inputMode="numeric"
            value={draft.bigBlindText}
            onChange={(event) => set({ bigBlindText: event.target.value })}
            autoComplete="off"
          />
        </div>
      )}

      <TextField
        label={t("nt_name")}
        name="name"
        value={draft.name}
        onChange={(event) => set({ name: event.target.value })}
        maxLength={40}
        autoComplete="off"
      />

      <FieldGroup label={t("nt_who")}>
        <Segmented
          value={draft.visibility}
          onChange={(visibility) => set({ visibility })}
          options={[
            { value: "open", label: t("nt_any") },
            { value: "private", label: t("nt_inv") },
          ]}
        />
      </FieldGroup>

      {/* 21: the computer is the dealer, so an empty seat stays empty. */}
      {fields.bots && (
        <FieldGroup label={t("nt_bots")}>
          <Segmented
            value={draft.botsAllowed ? "yes" : "no"}
            onChange={(value) => set({ botsAllowed: value === "yes" })}
            options={[
              { value: "yes", label: t("nt_botsYes") },
              { value: "no", label: t("nt_botsNo") },
            ]}
          />
        </FieldGroup>
      )}

      {siteVoice && (
        <FieldGroup label={t("nt_voice")} hint={t("nt_voiceHint")}>
          <Segmented
            value={draft.voice ? "on" : "off"}
            onChange={(value) => set({ voice: value === "on" })}
            options={[
              { value: "on", label: t("nt_voiceOn") },
              { value: "off", label: t("nt_voiceOff") },
            ]}
          />
        </FieldGroup>
      )}

      <FieldGroup label={t("nt_timer")}>
        <Segmented
          value={draft.timer ? "on" : "off"}
          onChange={(value) => set({ timer: value === "on" })}
          options={[
            { value: "off", label: t("nt_timerOff") },
            { value: "on", label: t("nt_timerOn", DEFAULT_TURN_SECONDS) },
          ]}
        />
        {/* 21 has a time limit of its own for every turn. */}
        {draft.game !== "twenty-one" && (
          <small className="field__hint">
            {t(
              "nt_timerHint",
              durationWords(t, props.idleTurnSeconds ?? IDLE_TURN_SECONDS),
            )}
          </small>
        )}
      </FieldGroup>

      {fields.stake === "none" ? (
        <p className="note">{t("nt_fun")}</p>
      ) : (
        <TextField
          label={t(
            fields.stake === "buy-in" ? "nt_buyin" : "nt_stake",
            currencyLabel(lang, currency),
          )}
          name="stake"
          dir="ltr"
          inputMode="numeric"
          value={draft.stakeText}
          onChange={(event) => set({ stakeText: event.target.value })}
          hint={
            fields.stake === "buy-in" ? (
              <>
                {t("curNote", currencyName(lang, currency))}
                <br />
                {t("nt_buyHint", currencyName(lang, currency))}
              </>
            ) : (
              t("curNote", currencyName(lang, currency))
            )
          }
          autoComplete="off"
        />
      )}

      {error && (
        <p className="form-result is-bad" role="alert">
          {/* The server checks the buy-in of a poker table against its blinds. */}
          {t(
            error === "err_bad_request" && draft.game === "poker"
              ? "nt_pokerBad"
              : error,
          )}
        </p>
      )}
      <div className="form-actions">
        <Button onClick={props.onCancel}>{t("cancel")}</Button>
        {/* The short way to the list of members: the table opens with
          its invite sheet. */}
        <Button kind="dark" busy={busy} onClick={() => create(true)}>
          {t("nt_goInvite")}
        </Button>
        <Button kind="main" type="submit" busy={busy}>
          {t("nt_go")}
        </Button>
      </div>
    </form>
  );
}
