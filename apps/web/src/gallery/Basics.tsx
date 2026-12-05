import { GAME_IDS, POKER_VARIANTS, type GameId } from "@charbarg/protocol";
import { useState } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { BarButton, Button, LangButton, LinkButton } from "../ui/Button.tsx";
import { FieldGroup, FormResult, TextField } from "../ui/Field.tsx";
import { Emblem, Icon, Logo, SuitIcon, type IconName } from "../ui/Icon.tsx";
import { FlatNote, Panel, SectionHead } from "../ui/Panel.tsx";
import { Chips, Segmented, Tiles } from "../ui/Pickers.tsx";
import { Section, Specimen, Specimens } from "./parts.tsx";

const COLOURS: [name: string, value: string, use: string][] = [
  ["--lajvard", "#172b5c", "Top bars, text, dark buttons, a chosen option"],
  ["--lajvard-d", "#101f45", "Star strip, reaction buttons, toast"],
  ["--firuze", "#0e6769", "The cloth, Mic on, good money numbers"],
  ["--firuze-d", "#0a5557", "Edge of Mic on, tint over blocked cards"],
  ["--firuze-l", "#4fb3aa", "A seat pip taken by a bot"],
  ["--zaferan", "#e0a11f", "Main action, the Hakem, this is you / now"],
  ["--zaferan-d", "#8f620a", "Edge of the main button, “Waiting for…”"],
  ["--gach", "#f6efdf", "The page. Text on the cloth and on lapis"],
  ["--card", "#fcf8ee", "Light button, quiet panel, playing card"],
  ["--khat", "#cfc2a3", "Hairline around panels and light buttons"],
  ["--hair", "rgba(207,194,163,.6)", "Line between rows inside a panel"],
  ["--lak", "#b23a2b", "Hearts, diamonds, money lost, muted, error"],
  ["--ink", "#172b5c", "Main text"],
  ["--ink-2", "#56607c", "Secondary text and small labels"],
];

export function ColoursAndType() {
  const { t } = useI18n();
  return (
    <Section title="Colours and type">
      <div className="swatches" dir="ltr">
        {COLOURS.map(([name, value, use]) => (
          <div className="swatch" key={name}>
            <i style={{ background: `var(${name})` }} />
            <b>
              {name} {value}
            </b>
            <span>{use}</span>
          </div>
        ))}
      </div>
      <Specimens>
        <Specimen name="Site name (ROYALE)">
          <span className="heading brand-size">{t("brand")}</span>
        </Specimen>
        <Specimen name="Section heading (ROYALE)">
          <div className="type-row">
            <span className="heading">{t("ledger")}</span>
            <span className="heading">{t("scoreTitle")}</span>
          </div>
        </Specimen>
        <Specimen name="Small label">
          <span className="label">{t("nt_name")}</span>
        </Specimen>
        <Specimen name="Text: 15 px, bold and grey">
          <div className="type-row">
            <b>{t("yourTable")}</b>
            <span>{t("yourTableSub")}</span>
            <span style={{ color: "var(--ink-2)" }}>{t("ledgerNote")}</span>
          </div>
        </Specimen>
      </Specimens>
    </Section>
  );
}

export function Buttons() {
  const { t } = useI18n();
  return (
    <Section title="Buttons">
      <Specimens>
        <Specimen name="Button main">
          <Button kind="main">{t("backToSeat")}</Button>
        </Specimen>
        <Specimen name="Button dark (with icon)">
          <Button kind="dark">{t("sit")}</Button>
          <Button kind="dark">
            <Icon name="plus" />
            {t("newTable")}
          </Button>
        </Specimen>
        <Specimen name="Button light">
          <Button>{t("watch")}</Button>
          <Button>{t("cancel")}</Button>
        </Specimen>
        <Specimen name="Button quiet">
          <Button kind="quiet">{t("chat")}</Button>
        </Specimen>
        <Specimen name="Button busy (dimmed: a form waits, or something is missing)">
          <Button kind="main" busy>
            {t("nt_go")}
          </Button>
          <Button kind="dark" busy>
            {t("send")}
          </Button>
          <Button busy>{t("cancel")}</Button>
        </Specimen>
        <Specimen name="LinkButton">
          <LinkButton>{t("seeAll")}</LinkButton>
        </Specimen>
        <Specimen name="LangButton (on a lapis bar)" on="bar">
          <LangButton />
        </Specimen>
        <Specimen name="BarButton back, close" on="bar">
          <BarButton kind="back">{t("lobby")}</BarButton>
          <BarButton kind="close">{t("close")}</BarButton>
        </Specimen>
      </Specimens>
    </Section>
  );
}

export function Panels() {
  const { t, money } = useI18n();
  return (
    <Section title="Panels">
      <Specimens>
        <Specimen name="Panel with a title">
          <Panel title={t("invite")} className="grow">
            <p className="panel__text">{t("inviteText")}</p>
            <p className="note">{t("ledgerNote")}</p>
          </Panel>
        </Specimen>
        <Specimen name="Rows inside a panel">
          <div className="panel panel--pad grow">
            <ul className="rows">
              <li>{t("owesYou", "Kaveh")}</li>
              <li>{t("owesYou", "Babak")}</li>
              <li>{t("youOwe", "Mina")}</li>
            </ul>
          </div>
        </Specimen>
        <Specimen name="FlatNote">
          <div className="grow">
            <FlatNote label={t("palL")}>{t("pal", "Shirin", 19, 28)}</FlatNote>
          </div>
        </Specimen>
        <Specimen name="SectionHead">
          <div className="grow">
            <SectionHead title={t("tables")}>
              <Button kind="dark">
                <Icon name="plus" />
                {t("newTable")}
              </Button>
            </SectionHead>
          </div>
        </Specimen>
        <Specimen name="Note">
          <p className="note">
            {t("nt_fun")} {money(0)}
          </p>
        </Specimen>
      </Specimens>
    </Section>
  );
}

export function TextBoxes() {
  const { t } = useI18n();
  return (
    <Section title="Text boxes">
      <Specimens>
        <Specimen name="TextField">
          <div className="grow">
            <TextField
              label={t("nt_name")}
              defaultValue={t("nt_nameDefault", "Ali")}
              autoComplete="off"
            />
          </div>
        </Specimen>
        <Specimen name="TextField with a hint (typed left to right)">
          <div className="grow">
            <TextField
              label={t("email")}
              type="email"
              dir="ltr"
              placeholder="name@example.com"
              hint={t("nt_voiceHint")}
              autoComplete="off"
            />
          </div>
        </Specimen>
        <Specimen name="TextField with a refusal of its own">
          <div className="grow">
            <TextField
              label={t("a_name")}
              defaultValue="Ali"
              hint={t("a_nameHint")}
              error={t("err_name_taken")}
              autoComplete="off"
            />
          </div>
        </Specimen>
        <Specimen name="FormResult good, bad">
          <div className="grow">
            <FormResult>{t("sent", "name@example.com")}</FormResult>
            <FormResult bad>{t("badEmail")}</FormResult>
          </div>
        </Specimen>
      </Specimens>
    </Section>
  );
}

type Filter = "all" | GameId;

export function OptionPickers() {
  const { t, num } = useI18n();
  const [voice, setVoice] = useState("on");
  const [who, setWho] = useState("any");
  const [game, setGame] = useState<GameId>("hokm");
  const [variant, setVariant] = useState<string>(POKER_VARIANTS[0]);
  const [filter, setFilter] = useState<Filter>("all");
  const filters: Filter[] = ["all", ...GAME_IDS];
  return (
    <Section title="Option pickers">
      <Specimens>
        <Specimen name="Segmented (two short choices)">
          <div className="grow">
            <FieldGroup label={t("nt_voice")} hint={t("nt_voiceHint")}>
              <Segmented
                value={voice}
                onChange={setVoice}
                options={[
                  { value: "on", label: t("nt_voiceOn") },
                  { value: "off", label: t("nt_voiceOff") },
                ]}
              />
            </FieldGroup>
          </div>
        </Specimen>
        <Specimen name="Segmented (long choices)">
          <div className="grow">
            <FieldGroup label={t("nt_who")}>
              <Segmented
                value={who}
                onChange={setWho}
                options={[
                  { value: "any", label: t("nt_any") },
                  { value: "invited", label: t("nt_inv") },
                ]}
              />
            </FieldGroup>
          </div>
        </Specimen>
        <Specimen name="Tiles small (text only)">
          <div className="grow">
            <FieldGroup label={t("nt_variant")}>
              <Tiles
                small
                value={variant}
                onChange={setVariant}
                options={POKER_VARIANTS.map((v) => ({
                  value: v,
                  label: t(`v_${v}`),
                }))}
              />
            </FieldGroup>
          </div>
        </Specimen>
      </Specimens>
      <Specimens wide>
        <Specimen name="Tiles with game emblems">
          <div className="grow">
            <FieldGroup label={t("nt_game")}>
              <Tiles
                value={game}
                onChange={setGame}
                emblem={(g) => g}
                options={GAME_IDS.map((g) => ({
                  value: g,
                  label: t(`g_${g}`),
                }))}
              />
            </FieldGroup>
          </div>
        </Specimen>
        <Specimen name="Chips (game filter, with counts)">
          <div className="grow">
            <Chips
              label={t("nt_game")}
              value={filter}
              onChange={setFilter}
              options={filters.map((g, i) =>
                g === "all"
                  ? { value: g, label: t("all"), count: num(6) }
                  : {
                      value: g,
                      label: t(`g_${g}`),
                      emblem: g,
                      count: num(i % 3),
                    },
              )}
            />
          </div>
        </Specimen>
        <Specimen name="Chips (no counts)">
          <div className="grow">
            <Chips
              label={t("nt_game")}
              value={filter}
              onChange={setFilter}
              options={filters.map((g) =>
                g === "all"
                  ? { value: g, label: t("all") }
                  : { value: g, label: t(`g_${g}`), emblem: g },
              )}
            />
          </div>
        </Specimen>
      </Specimens>
    </Section>
  );
}

const ICON_NAMES: IconName[] = [
  "back",
  "plus",
  "lock",
  "eye",
  "mic",
  "micOff",
  "speaker",
  "speakerOff",
];
const EMBLEM_SIZES: [px: number, use: string][] = [
  [38, "38 lobby row"],
  [30, "30 form tile"],
  [26, "26 stats table"],
  [22, "22 filter chip"],
];

export function EmblemsAndIcons() {
  const { t } = useI18n();
  return (
    <Section title="Emblems and icons">
      <Specimens wide>
        <Specimen name="Emblem: the six games, 48 px">
          <div className="emblem-row">
            {GAME_IDS.map((g) => (
              <figure key={g} style={{ color: "var(--lajvard)" }}>
                <span className="sized" style={{ width: 48 }}>
                  <Emblem game={g} />
                </span>
                <b>{t(`g_${g}`)}</b>
              </figure>
            ))}
          </div>
        </Specimen>
      </Specimens>
      <Specimens>
        <Specimen name="Emblem sizes">
          <div className="emblem-row" dir="ltr">
            {EMBLEM_SIZES.map(([px, use]) => (
              <figure key={px} style={{ color: "var(--lajvard)" }}>
                <span className="sized" style={{ width: px }}>
                  <Emblem game="hokm" />
                </span>
                <span>{use}</span>
              </figure>
            ))}
          </div>
        </Specimen>
        <Specimen name="Emblem on a chosen (lapis) tile: ivory shape" on="bar">
          <div className="emblem-row">
            {GAME_IDS.map((g) => (
              <span key={g} className="sized" style={{ width: 30 }}>
                <Emblem game={g} />
              </span>
            ))}
          </div>
        </Specimen>
        <Specimen name="Logo">
          <span className="sized" style={{ width: 30 }}>
            <Logo />
          </span>
        </Specimen>
        <Specimen name="SuitIcon: spades, clubs lapis; hearts, diamonds red">
          <div className="emblem-row">
            {(["S", "C"] as const).map((s) => (
              <span
                key={s}
                className="sized"
                style={{ width: 24, color: "var(--lajvard)" }}
              >
                <SuitIcon suit={s} />
              </span>
            ))}
            {(["H", "D"] as const).map((s) => (
              <span
                key={s}
                className="sized"
                style={{ width: 24, color: "var(--lak)" }}
              >
                <SuitIcon suit={s} />
              </span>
            ))}
          </div>
        </Specimen>
        <Specimen name="Icon">
          <div className="emblem-row" dir="ltr">
            {ICON_NAMES.map((name) => (
              <figure key={name}>
                <Icon name={name} />
                <span>{name}</span>
              </figure>
            ))}
          </div>
        </Specimen>
      </Specimens>
    </Section>
  );
}
