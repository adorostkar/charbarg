import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { AuthLayout } from "./AuthLayout.tsx";

/** The server could not be reached. One button tries again. */
export function ServerDownScreen(props: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <AuthLayout>
      <h1>{t("down_h")}</h1>
      <p className="panel__text" role="alert">
        {t("err_network")}
      </p>
      <Button kind="dark" onClick={props.onRetry}>
        {t("tryAgain")}
      </Button>
    </AuthLayout>
  );
}
