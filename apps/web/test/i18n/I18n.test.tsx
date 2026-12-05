import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import type { Currency } from "../../src/i18n/format.ts";
import { I18nProvider, startLang, useI18n } from "../../src/i18n/I18n.tsx";

const euro: Currency = { code: "EUR", decimals: 2 };

function Probe() {
  const { lang, t, money, setLang } = useI18n();
  return (
    <>
      <p>{t("seatsOf", 2, 4)}</p>
      <p>{money(2000)}</p>
      <button onClick={() => setLang(lang === "en" ? "fa" : "en")}>
        switch
      </button>
    </>
  );
}

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("language switch", () => {
  test("the page turns right to left for Persian and back for English", async () => {
    render(
      <I18nProvider currency={euro} lang="en">
        <Probe />
      </I18nProvider>,
    );
    const html = document.documentElement;
    expect(html.lang).toBe("en");
    expect(html.dir).toBe("ltr");
    expect(screen.getByText("2 of 4 seats")).toBeTruthy();
    expect(screen.getByText("€20")).toBeTruthy();

    await userEvent.click(screen.getByRole("button"));
    expect(html.lang).toBe("fa");
    expect(html.dir).toBe("rtl");
    expect(document.title).toBe("چهاربرگ");
    expect(screen.getByText("۲ از ۴ صندلی")).toBeTruthy();
    expect(screen.getByText("۲۰ یورو")).toBeTruthy();

    await userEvent.click(screen.getByRole("button"));
    expect(html.lang).toBe("en");
    expect(html.dir).toBe("ltr");
  });

  test("the choice is kept for the next visit", async () => {
    render(
      <I18nProvider currency={euro} lang="en">
        <Probe />
      </I18nProvider>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(startLang()).toBe("fa");
  });

  test("?lang= in the address wins over the kept choice", () => {
    window.localStorage.setItem("charbarg.lang", "fa");
    expect(startLang()).toBe("fa");
    window.history.replaceState(null, "", "/?lang=en");
    expect(startLang()).toBe("en");
  });
});
