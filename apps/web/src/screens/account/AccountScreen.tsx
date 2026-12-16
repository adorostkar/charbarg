import {
  DisplayName,
  PASSWORD_MIN_LENGTH,
  type Me,
  type PreferenceChanges,
} from "@charbarg/protocol";
import { useState, type FormEvent } from "react";
import { useSubmit } from "../../api/useSubmit.ts";
import type { Lang } from "../../i18n/format.ts";
import { useI18n } from "../../i18n/I18n.tsx";
import type { MessageKey } from "../../i18n/messages.ts";
import { Button } from "../../ui/Button.tsx";
import { ContextBox, Ltr } from "../../ui/ContextBox.tsx";
import { cx } from "../../ui/cx.ts";
import { FieldGroup, TextField } from "../../ui/Field.tsx";
import { Monogram } from "../../ui/Monogram.tsx";
import { Panel } from "../../ui/Panel.tsx";
import { Segmented } from "../../ui/Pickers.tsx";
import { PlaySettings } from "../../ui/PlaySettings.tsx";

/** Where the page of my account is. A guest has no such page. */
export const ACCOUNT_PATH = "/account";

/** The button of a small form with what became of it beside it. */
function SaveRow(props: {
  label: string;
  busy: boolean;
  error: string | null;
  done: string | false;
}) {
  return (
    <div className="account-page__save">
      <Button kind="dark" type="submit" busy={props.busy}>
        {props.label}
      </Button>
      <span
        className={cx("form-result", props.error && "is-bad")}
        role="status"
      >
        {props.error ?? props.done}
      </span>
    </div>
  );
}

/**
 * My account: my name, my password, my switches for play, my language,
 * and where else I am signed in. Each has its own box and its own
 * button, so one change does not wait for another. The switches have no
 * button: a tap saves. The email address is shown and cannot be changed
 * here. It goes inside a `SiteShell`.
 *
 * A refusal that is about one box stands at that box: a name another
 * person has, a current password that is not right.
 */
export function AccountScreen(props: {
  me: Me;
  /** Change my name. A refusal is thrown, such as `name_taken`. */
  onRename: (name: string) => Promise<void>;
  /** Change my password. A refusal is thrown, such as `wrong_password`. */
  onChangePassword: (current: string, next: string) => Promise<void>;
  /**
   * How many other devices are signed in to my account. `null`: not
   * known, so the box does not show.
   */
  others: number | null;
  /** Sign out everywhere else. */
  onEndOthers: () => Promise<void>;
  /**
   * Change my switches for play (`me.preferences`). A failure is
   * thrown, and `me` then has the old value again.
   */
  onSetPreferences: (changes: PreferenceChanges) => Promise<void>;
  onSignOut: () => void;
}) {
  const { t, lang, setLang } = useI18n();
  const { me, others } = props;

  // ---- name
  const [name, setName] = useState(me.name);
  const rename = useSubmit();
  const [renamed, setRenamed] = useState(false);
  const nameTaken = rename.error === "err_name_taken";
  const saveName = async (event: FormEvent) => {
    event.preventDefault();
    setRenamed(false);
    const shown = DisplayName.safeParse(name);
    if (!shown.success) return rename.setError("a_nameNeed");
    if (shown.data === me.name) return rename.setError(null);
    const done = await rename.run(() => props.onRename(shown.data));
    if (done) setName(shown.data);
    setRenamed(done);
  };

  // ---- password
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const password = useSubmit();
  const [changed, setChanged] = useState(false);
  const wrongPassword = password.error === "err_wrong_password";
  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setChanged(false);
    if (current === "") return password.setError("acc_passNeed");
    if (next.length < PASSWORD_MIN_LENGTH) return password.setError("a_short");
    const done = await password.run(() =>
      props.onChangePassword(current, next),
    );
    if (done) {
      setCurrent("");
      setNext("");
    }
    setChanged(done);
  };

  // ---- other devices
  const end = useSubmit();
  const [ended, setEnded] = useState(false);

  const text = (key: MessageKey | null) =>
    key === null ? null : t(key, PASSWORD_MIN_LENGTH);

  return (
    <main className="account-page">
      <div className="page-hello">
        <h1>{t("acc_my")}</h1>
        <p>{t("acc_sub")}</p>
      </div>

      <div className="account-page__main">
        <div>
          <ContextBox mark={<Monogram name={me.name} />} title={me.name}>
            <span>
              {me.email && (
                <>
                  <Ltr>{me.email}</Ltr> ·{" "}
                </>
              )}
              {t(`acc_role_${me.role}`)}
            </span>
          </ContextBox>
          <p className="note">{t("acc_mailNote")}</p>
        </div>

        <Panel title={t("acc_nameH")}>
          <form onSubmit={saveName} noValidate>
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
            <SaveRow
              label={t("acc_nameSave")}
              busy={rename.busy}
              error={nameTaken ? null : text(rename.error)}
              done={renamed && t("acc_nameDone")}
            />
          </form>
        </Panel>

        <Panel title={t("acc_passH")}>
          <form onSubmit={savePassword} noValidate>
            {/* For the password manager: whose password this is. */}
            {me.email && (
              <input
                type="email"
                name="email"
                autoComplete="username"
                value={me.email}
                readOnly
                hidden
              />
            )}
            <TextField
              label={t("acc_passNow")}
              type="password"
              name="current"
              dir="ltr"
              autoComplete="current-password"
              error={wrongPassword ? t("err_wrong_password") : undefined}
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
            <TextField
              label={t("a_newPass")}
              type="password"
              name="password"
              dir="ltr"
              autoComplete="new-password"
              hint={t("a_passHint", PASSWORD_MIN_LENGTH)}
              value={next}
              onChange={(event) => setNext(event.target.value)}
            />
            <SaveRow
              label={t("acc_passSave")}
              busy={password.busy}
              error={wrongPassword ? null : text(password.error)}
              done={changed && t("acc_passDone")}
            />
          </form>
        </Panel>
      </div>

      <aside className="account-page__side">
        <Panel title={t("set_playH")}>
          <PlaySettings
            preferences={me.preferences}
            onChange={props.onSetPreferences}
            full
          />
        </Panel>

        <Panel title={t("acc_langH")}>
          <FieldGroup
            label={<span className="sr-only">{t("acc_langH")}</span>}
            hint={t("acc_langText")}
          >
            <Segmented<Lang>
              value={lang}
              onChange={setLang}
              options={[
                { value: "en", label: "English" },
                { value: "fa", label: "فارسی" },
              ]}
            />
          </FieldGroup>
        </Panel>

        {others !== null && (
          <Panel title={t("acc_devH")}>
            <p className="panel__text">
              {others === 0
                ? t("acc_dev0")
                : others === 1
                  ? t("acc_dev1")
                  : t("acc_devN", others)}
            </p>
            {(others > 0 || end.error) && (
              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  setEnded(false);
                  void end.run(props.onEndOthers).then(setEnded);
                }}
              >
                <SaveRow
                  label={t("acc_devEnd")}
                  busy={end.busy}
                  error={text(end.error)}
                  done={false}
                />
              </form>
            )}
            {ended && others === 0 && (
              <p className="form-result" role="status">
                {t("acc_devDone")}
              </p>
            )}
          </Panel>
        )}

        <div className="account-page__out">
          <Button onClick={props.onSignOut}>{t("acc_out")}</Button>
        </div>
      </aside>
    </main>
  );
}
