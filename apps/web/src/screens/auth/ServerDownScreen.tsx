import { useState } from "react";
import { useI18n } from "../../i18n/I18n.tsx";
import { Button } from "../../ui/Button.tsx";
import { FormResult } from "../../ui/Field.tsx";
import { AuthLayout } from "./AuthLayout.tsx";

/**
 * The server could not be reached. One button tries again. If the page
 * is still here after a try, a line says that there was no answer.
 */
export function ServerDownScreen(props: { onRetry: () => void }) {
  const { t } = useI18n();
  const [tried, setTried] = useState(false);
  return (
    <AuthLayout>
      <h1>{t("down_h")}</h1>
      <p className="panel__text" role="alert">
        {t("dn_text")}
      </p>
      <div className="auth__acts">
        <Button
          kind="main"
          onClick={() => {
            setTried(true);
            props.onRetry();
          }}
        >
          {t("tryAgain")}
        </Button>
      </div>
      <FormResult bad>{tried && t("dn_still")}</FormResult>
    </AuthLayout>
  );
}
