import { expect, test, type Page } from "@playwright/test";
import {
  PAGE_POLICY,
  POLICY_PROBE,
  serveBuiltPage,
  type BuiltPage,
} from "./builtPage.ts";
import { DESKTOP, PHONE } from "./sizes.ts";

/** The 2 px saffron focus mark with a 2 px gap, as the design asks. */
const FOCUS_MARK = "solid 2px rgb(224, 161, 31)";

async function openGallery(page: Page, path = "/gallery?lang=en") {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
}

test("the gallery opens with no errors and with both fonts", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await openGallery(page);
  await expect(
    page.getByRole("heading", { name: "Design system" }),
  ).toBeVisible();
  const fonts = await page.evaluate(() => ({
    royale: document.fonts.check('600 20px "ROYALE"', "TABLES"),
    vazirmatn: document.fonts.check('400 15px "Vazirmatn"', "میز"),
  }));
  expect(fonts).toEqual({ royale: true, vazirmatn: true });
  expect(problems).toEqual([]);
});

test("the language button turns the page right to left and back", async ({
  page,
}) => {
  await openGallery(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("dir", "ltr");
  await page.getByRole("button", { name: "فارسی" }).first().click();
  await expect(html).toHaveAttribute("dir", "rtl");
  await expect(html).toHaveAttribute("lang", "fa");
  await page.getByRole("button", { name: "English" }).first().click();
  await expect(html).toHaveAttribute("dir", "ltr");
});

test.describe("layout", () => {
  test("a wide window gets the desktop layout", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openGallery(page);
    await expect(page.locator(".layout")).toHaveClass(/is-desktop/);
    await expect(page.locator(".topbar__nav")).toBeVisible();
  });

  test("a narrow window gets the phone layout", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await openGallery(page);
    await expect(page.locator(".layout")).toHaveClass(/is-phone/);
    await expect(page.locator(".topbar__nav")).toBeHidden();
  });

  test("the phone preview shows the phone layout in a wide window", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await openGallery(page, "/phone/gallery?lang=en");
    await expect(page.locator(".layout")).toHaveClass(/is-phone/);
    const box = await page.locator(".phone-box").boundingBox();
    expect(box?.width).toBe(PHONE.width);

    // A sheet is in the top layer of the browser. It must still open
    // inside the box.
    await page.getByRole("button", { name: "New table" }).last().click();
    const sheet = await page.getByRole("dialog").boundingBox();
    expect(sheet?.x).toBe(box?.x);
    expect(sheet?.width).toBe(PHONE.width);
    expect(sheet!.y + sheet!.height).toBeCloseTo(box!.y + box!.height, 0);
  });
});

test.describe("keyboard", () => {
  test("every control reached with Tab shows the focus mark", async ({
    page,
  }) => {
    await openGallery(page);
    for (let stop = 0; stop < 40; stop++) {
      await page.keyboard.press("Tab");
      const outline = await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement!);
        return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
      });
      expect(outline, `tab stop ${stop + 1}`).toBe(FOCUS_MARK);
    }
  });

  test("a sheet takes the focus, closes with Escape and gives the focus back", async ({
    page,
  }) => {
    await openGallery(page);
    const opener = page.getByRole("button", { name: "New table" }).last();
    await opener.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "New table" });
    await expect(sheet).toBeVisible();
    expect(
      await page.evaluate(() => !!document.activeElement?.closest("dialog")),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("Enter lifts a card I may play, and Enter again plays it", async ({
    page,
  }) => {
    await openGallery(page);
    const card = page.getByRole("button", { name: "7 Clubs" }).first();
    await card.focus();
    await page.keyboard.press("Enter");
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("onPlay: 7C")).toHaveCount(0);
    // Escape puts it back.
    await page.keyboard.press("Escape");
    await expect(card).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByText("onPlay: 7C")).toBeVisible();
  });
});

test("with reduced motion nothing moves, and the turn outline is a steady line", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openGallery(page);
  const ring = page.locator(".seat-mark.is-turn .seat-mark__ring").first();
  await expect(ring).toHaveCSS("animation-name", "none");
  await expect(ring).toHaveCSS("opacity", "1");
  await expect(page.locator(".btn").first()).toHaveCSS(
    "transition-duration",
    "0s",
  );
});

/**
 * The line beside my name at the table: whose turn it is and what I must
 * do. Its words also come up in the chat, so a check must look here.
 */
const turnLine = (page: Page) => page.locator(".my-seat__now");

test.describe("the pages, with sample data", () => {
  test("the lobby leads to my table, and the table back to the lobby", async ({
    page,
  }) => {
    await page.goto("/sample?lang=en");
    await expect(page.getByRole("heading", { name: "Tables" })).toBeVisible();
    await page.getByRole("link", { name: "Back to your seat" }).click();
    await expect(page).toHaveURL(/\/sample\/tables\/t1$/);
    await expect(turnLine(page)).toContainText("Your turn");
    await page.getByRole("link", { name: "Lobby" }).click();
    await expect(page.getByRole("heading", { name: "Tables" })).toBeVisible();
  });

  test("the table screen fills the window and does not scroll", async ({
    page,
  }) => {
    for (const size of [PHONE, DESKTOP]) {
      await page.setViewportSize(size);
      await page.goto("/sample/tables/t1?lang=en");
      const fits = await page.evaluate(
        () => document.documentElement.scrollHeight <= window.innerHeight,
      );
      expect(fits, `${size.width} px wide`).toBe(true);
    }
  });

  test("the page points at no card: none is lifted before I touch it, and the ones I may not play are tinted", async ({
    page,
  }) => {
    await page.goto("/sample/tables/t1?lang=en");
    await expect(turnLine(page)).toContainText("You must follow Clubs");
    const cards = page.locator(".hand .playing-card");
    await expect(cards).toHaveCount(8);
    // Two clubs may be played. They lie in the row like the others.
    await expect(page.locator('.hand [aria-disabled="false"]')).toHaveCount(2);
    const looks = await cards.evaluateAll((all) =>
      all.map((card) => ({
        moved: getComputedStyle(card).transform !== "none",
        tinted: getComputedStyle(card, "::after").content !== "none",
        ok: card.getAttribute("aria-disabled") === "false",
      })),
    );
    expect(looks.filter((card) => card.moved)).toEqual([]);
    expect(looks.every((card) => card.tinted === !card.ok)).toBe(true);
  });

  test("a card I play goes to the table, and the trick is held for a moment", async ({
    page,
  }) => {
    await page.goto("/sample/tables/t1?lang=en");
    const ace = page.getByRole("button", { name: "A Clubs" });
    const hand = page.locator(".hand button");
    // One tap does not play the card. It lifts it, and the line says
    // what the next tap does.
    await ace.click();
    await expect(ace).toHaveAttribute("aria-pressed", "true");
    await expect(ace).toHaveClass(/is-picked/);
    await expect(turnLine(page)).toContainText("Tap the card again to play it");
    await expect(hand).toHaveCount(8);
    await expect(page.locator(".trick__card")).toHaveCount(3);
    // A tap on another card moves the lift. A tap on the cloth puts the
    // card back.
    const seven = page.getByRole("button", { name: "7 Clubs" });
    await seven.click();
    await expect(ace).toHaveAttribute("aria-pressed", "false");
    await expect(seven).toHaveAttribute("aria-pressed", "true");
    await page.locator(".cloth").click({ position: { x: 40, y: 300 } });
    await expect(seven).toHaveAttribute("aria-pressed", "false");
    await expect(turnLine(page)).toContainText("You must follow Clubs");
    await expect(hand).toHaveCount(8);
    // The second tap on the lifted card plays it.
    await ace.click();
    await ace.click();
    await expect(hand).toHaveCount(7);
    // The ace wins the trick: its card on the table gets the outline.
    await expect(page.locator(".trick__card.is-won")).toHaveAccessibleName(
      "A Clubs",
    );
    await expect(turnLine(page)).toContainText("You take the trick");
    // Then the trick is taken away, and I lead the next one.
    await expect(turnLine(page)).toContainText("Lead any card");
    await expect(
      page.getByRole("img", { name: "We: 4 of 7 tricks" }),
    ).toBeVisible();
  });

  // The cards in the middle lie in a fixed order: top, left, bottom,
  // right. So no card covers the rank and suit of another one.
  test("a trick of four cards shows the corner mark of every card, and a note on the cloth lies over the cards", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/sample/moments/trick-four?lang=en");
    await expect(page.locator(".trick__card")).toHaveCount(4);
    // The share of each corner mark that shows, in percent.
    const shown = await page.evaluate(() =>
      [...document.querySelectorAll(".trick__card")].map((card) => {
        const mark = card
          .querySelector(".playing-card__index")!
          .getBoundingClientRect();
        let seen = 0;
        let all = 0;
        for (let x = mark.left + 1; x < mark.right; x += 2) {
          for (let y = mark.top + 1; y < mark.bottom; y += 2) {
            all += 1;
            const top = document.elementFromPoint(x, y);
            if (top?.closest(".trick__card") === card) seen += 1;
          }
        }
        return Math.round((100 * seen) / all);
      }),
    );
    expect(shown).toEqual([100, 100, 100, 100]);

    // A small phone, where a note takes most of the middle.
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/sample/moments/lost-connection?lang=en");
    await expect(page.locator(".trick__card")).toHaveCount(3);
    const covered = await page.evaluate(() => {
      const note = document.querySelector(".slip")!;
      const box = note.getBoundingClientRect();
      let cards = 0;
      for (let x = box.left + 4; x < box.right - 4; x += 6) {
        for (let y = box.top + 4; y < box.bottom - 4; y += 6) {
          if (!note.contains(document.elementFromPoint(x, y))) cards += 1;
        }
      }
      return cards;
    });
    expect(covered).toBe(0);
  });

  // The only card I can play: there is nothing to choose, so the page
  // lifts it by itself, and one tap plays it.
  for (const [path, only, suit] of [
    ["c/13", "7 Clubs", "Clubs"],
    ["b/12", "4 Spades", "Spades"],
  ] as const) {
    test(`the only card I can play is lifted by itself, and one tap plays it: ${path}`, async ({
      page,
    }) => {
      await page.setViewportSize(PHONE);
      await page.goto(`/sample/hand/${path}/only?lang=en`);
      const card = page.locator(`.hand button[aria-label="${only}"]`);
      await expect(card).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator('.hand [aria-pressed="true"]')).toHaveCount(1);
      // The line is the line of the start of my turn: I did not tap.
      await expect(turnLine(page)).toContainText(`You must follow ${suit}`);
      // The page waits for me: nothing is played by itself.
      await page.waitForTimeout(2_000);
      await expect(card).toHaveCount(1);
      await card.locator(".playing-card__index").first().click();
      await expect(card).toHaveCount(0);
      await expect(turnLine(page)).not.toContainText("Auto-play");
    });
  }

  test("with Auto-play on the page plays my only card after a short wait, and says so", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/sample/hand/c/13/only?lang=en&auto=1");
    const card = page.locator('.hand button[aria-label="7 Clubs"]');
    await expect(card).toHaveAttribute("aria-pressed", "true");
    const start = Date.now();
    await expect(card).toHaveCount(0);
    // Not at once: that would tell the others that it was my only club.
    expect(Date.now() - start).toBeGreaterThan(700);
    await expect(turnLine(page)).toContainText("Auto-play: your only card");
    await expect(page.locator(".hand .playing-card")).toHaveCount(12);
  });

  // The three layouts of my hand ("My hand" in DESIGN.md), on the sample
  // tables that set one of them: a is big cards, b the fan, c two rows.
  for (const layout of ["a", "b", "c"]) {
    test(`my hand, layout ${layout}: 13 cards stay inside the cloth of a phone, and two taps play a card`, async ({
      page,
    }) => {
      await page.setViewportSize(PHONE);
      await page.goto(`/sample/hand/${layout}/13/follow?lang=en`);
      await expect(turnLine(page)).toContainText("You must follow Clubs");
      const cards = page.locator(".hand .playing-card");
      await expect(cards).toHaveCount(13);
      // No card lies on the star border, and the page does not scroll.
      const outside = await page.evaluate(() => {
        const cloth = document.querySelector(".cloth")!;
        const edge = getComputedStyle(cloth);
        const box = cloth.getBoundingClientRect();
        const left = box.left + parseFloat(edge.borderLeftWidth);
        const right = box.right - parseFloat(edge.borderRightWidth);
        const bottom = box.bottom - parseFloat(edge.borderBottomWidth);
        return [...document.querySelectorAll(".hand .playing-card")]
          .map((card) => card.getBoundingClientRect())
          .filter(
            (at) =>
              at.left < left - 0.5 ||
              at.right > right + 0.5 ||
              at.bottom > bottom + 0.5,
          ).length;
      });
      expect(outside).toBe(0);
      const fits = await page.evaluate(
        () => document.documentElement.scrollHeight <= window.innerHeight,
      );
      expect(fits).toBe(true);
      // The cards overlap: a finger lands on the corner that shows.
      const corner = { position: { x: 8, y: 24 } };
      const ace = page.getByRole("button", { name: "A Clubs" });
      // Where the other cards lie: a lifted card must move none of
      // them, or a second tap could land on another card.
      const others = () =>
        cards.evaluateAll((all) =>
          all
            .filter((card) => card.getAttribute("aria-label") !== "A Clubs")
            .map((card) => {
              const at = card.getBoundingClientRect();
              return [Math.round(at.left), Math.round(at.top)];
            }),
        );
      const before = await others();
      await ace.click(corner);
      await expect(ace).toHaveClass(/is-picked/);
      expect(await others()).toEqual(before);
      await expect(turnLine(page)).toContainText(
        "Tap the card again to play it",
      );
      await expect(cards).toHaveCount(13);
      await ace.click(corner);
      await expect(cards).toHaveCount(12);
    });

    test(`my hand, layout ${layout}: a tap low on the part of a card that shows lifts that card`, async ({
      page,
    }) => {
      await page.setViewportSize(PHONE);
      await page.goto(`/sample/hand/${layout}/13/rest?lang=en`);
      const cards = page.locator(".hand .playing-card");
      await expect(cards).toHaveCount(13);
      // For every card: a point two thirds down the card, in the middle
      // of the part of it that shows there. Where two rows overlap, the
      // back row shows only its upper part: there the point is higher.
      const points = await cards.evaluateAll((all) =>
        all.map((card) => {
          const box = card.getBoundingClientRect();
          for (const part of [0.66, 0.3]) {
            const y = box.top + box.height * part;
            const seen: number[] = [];
            for (let x = box.left; x <= box.right; x += 1) {
              const hit = document.elementFromPoint(x, y);
              if (hit?.closest(".playing-card") === card) seen.push(x);
            }
            if (seen.length > 0) {
              return {
                name: card.getAttribute("aria-label")!,
                x: seen[Math.floor(seen.length / 2)]!,
                y,
                width: seen.length,
              };
            }
          }
          throw new Error(`${card.getAttribute("aria-label")} does not show`);
        }),
      );
      // No card is a sliver there: a finger has a part of it to aim at.
      expect(Math.min(...points.map((point) => point.width))).toBeGreaterThan(
        13,
      );
      for (const point of points) {
        await page.mouse.click(point.x, point.y);
        await expect(page.locator(".hand .is-picked")).toHaveAccessibleName(
          point.name,
        );
      }
      await expect(cards).toHaveCount(13);
    });
  }

  test("the layout of my hand changes at once when I choose another one, in the middle of a hand", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/sample/tables/t1?lang=en");
    const hand = page.locator(".hand");
    // A person who never chose has two rows.
    await expect(hand).toHaveClass("hand hand--rows");
    await page.getByRole("button", { name: "Open the table panel" }).click();
    const mine = page.getByRole("group", { name: "My cards" });
    await expect(
      mine.getByRole("button", { name: "Two rows" }),
    ).toHaveAttribute("aria-pressed", "true");
    await mine.getByRole("button", { name: "Fan" }).click();
    await expect(hand).toHaveClass("hand hand--fan");
    await mine.getByRole("button", { name: "Big cards" }).click();
    await expect(hand).toHaveClass("hand hand--big");
    await expect(page.locator(".hand .playing-card")).toHaveCount(8);
    await expect(turnLine(page)).toContainText("You must follow Clubs");
  });

  // A layout of my hand is higher than the plain row. The cloth has a
  // fixed height: my hand gives the room that the middle needs.
  for (const layout of ["big", "fan"]) {
    test(`my hand, layout ${layout}: in a short window the Hakem can still confirm the trump`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(`/sample/moments/trump?lang=en&hand=${layout}`);
      await expect(page.locator(".hand")).toHaveClass(`hand hand--${layout}`);
      await page
        .getByRole("group", { name: "Choose the trump" })
        .getByRole("button", { name: "Spades" })
        .click();
      const confirm = page.getByRole("button", { name: "Spades is trump" });
      // My row does not lie over the button: the click lands on it.
      await confirm.click({ timeout: 5_000 });
      const button = (await confirm.boundingBox())!;
      const mine = (await page.locator(".my-seat").boundingBox())!;
      expect(button.y + button.height).toBeLessThanOrEqual(mine.y);
    });
  }

  test("my hand in two rows gives room to the bid of Shelem on a phone with the bars of the browser", async ({
    page,
  }) => {
    // An iPhone of 390 by 844 in Safari: the page is about 664 high.
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto("/sample/shelem/moments/bid?lang=en&hand=rows");
    await expect(page.locator(".hand .hand__row")).toHaveCount(2);
    await expect(page.locator(".hand .playing-card")).toHaveCount(12);
    // The sheet of the bids ends over my row, and every card is whole.
    await expect
      .poll(async () => {
        const sheet = (await page.locator(".cloth-pad").boundingBox())!;
        const mine = (await page.locator(".my-seat").boundingBox())!;
        return sheet.y + sheet.height - mine.y;
      })
      .toBeLessThanOrEqual(0);
    const card = (await page
      .locator(".hand .playing-card")
      .first()
      .boundingBox())!;
    expect(card.width).toBeGreaterThanOrEqual(40);
  });

  test("the new-table form shows what a 21 table asks for", async ({
    page,
  }) => {
    await page.goto("/sample?lang=en");
    await page.getByRole("button", { name: "New table" }).click();
    const form = page.getByRole("dialog", { name: "New table" });
    await expect(form.getByLabel("Stake per match (€)")).toBeVisible();
    await form.getByRole("button", { name: "21" }).click();
    await expect(form.getByLabel("Stake per match (€)")).toBeHidden();
    await expect(form.getByText(/21 is played for fun/)).toBeVisible();
    await form.getByRole("button", { name: "Open the table" }).click();
    await expect(page.getByText("Host: you", { exact: true })).toBeVisible();
  });
});

test.describe("the built page under a page policy with no eval", () => {
  // One build for all of them.
  test.describe.configure({ mode: "serial" });
  let site: BuiltPage;
  test.beforeAll(async () => {
    site = await serveBuiltPage();
  });
  test.afterAll(async () => {
    await site?.close();
  });

  // A page that reads a reply of the server, the design system, and
  // pages with the sample data and the rules of a game.
  for (const [path, heading] of [
    ["/signin", "Sign in"],
    ["/gallery", "Design system"],
    ["/sample", "Tables"],
    ["/sample/stats", "Your numbers"],
    ["/sample/tables/t1", "Friday night Hokm"],
  ] as const) {
    test(`${path} runs with no eval and no new Function`, async ({ page }) => {
      const refused: string[] = [];
      // The browser tells the page about everything the policy refused.
      await page.exposeFunction("policyRefused", (what: string) =>
        refused.push(what),
      );
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          const tell = (
            window as unknown as { policyRefused: (what: string) => void }
          ).policyRefused;
          tell(`${event.violatedDirective}: ${event.blockedURI}`);
        });
      });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });

      const reply = await page.goto(`${site.url}${path}?lang=en`);
      expect(reply!.headers()["content-security-policy"]).toBe(PAGE_POLICY);
      await expect(
        page.getByRole("heading", { name: heading }).first(),
      ).toBeVisible();
      // The policy is at work: the browser refuses the `new Function`
      // of a small script of the check. It must come from the site: what
      // Playwright runs in a page by itself is not held to the policy.
      await page.addScriptTag({ url: `${site.url}${POLICY_PROBE}` });
      const probe = await page.evaluate(
        () => (window as unknown as { policyProbe: string }).policyProbe,
      );
      expect(probe).toBe("refused");
      expect(refused).toEqual(["script-src: eval"]);
      // And that was the only thing it refused, with no error of the app.
      expect(errors.filter((text) => !text.includes("unsafe-eval"))).toEqual(
        [],
      );
    });
  }

  // The real site lets a page fetch from the site only
  // (`default-src 'self'`), not from a `data:` address. A build puts a
  // small file into the script as such an address, if nobody stops it.
  test("every game sound is a file of the site, fetched when the table opens, and a played card has one sound", async ({
    page,
  }) => {
    const fetched: string[] = [];
    page.on("response", (reply) => {
      const { pathname } = new URL(reply.url());
      if (pathname.endsWith(".mp3")) fetched.push(`${reply.status()}`);
    });
    // Count what the page asks its sound output to play.
    await page.addInitScript(() => {
      const scope = window as unknown as { soundsStarted: number };
      scope.soundsStarted = 0;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        scope.soundsStarted += 1;
        return start.apply(this, args);
      };
    });
    const started = () =>
      page.evaluate(
        () => (window as unknown as { soundsStarted: number }).soundsStarted,
      );
    await page.setViewportSize(PHONE);
    await page.goto(`${site.url}/sample/hand/c/13/only?lang=en`);
    const card = page.locator('.hand button[aria-label="7 Clubs"]');
    await expect(card).toHaveAttribute("aria-pressed", "true");
    // The table fetches the files when it opens, so they are there at
    // my first tap. Nobody tapped yet: nothing sounds.
    await expect.poll(() => fetched).toHaveLength(9);
    expect(new Set(fetched)).toEqual(new Set(["200"]));
    expect(await started()).toBe(0);
    // My first tap plays my only card: it sounds, at this first tap.
    await card.locator(".playing-card__index").first().click();
    await expect.poll(started).toBeGreaterThanOrEqual(1);
    expect(fetched).toHaveLength(9);
    // The bots play on and I get the turn again: I lead a card, and it
    // has one sound, not two.
    await expect(turnLine(page)).toContainText("Your turn", {
      timeout: 15_000,
    });
    const before = await started();
    const next = page.locator('.hand button[aria-disabled="false"]').first();
    await next.locator(".playing-card__index").first().click();
    await next.locator(".playing-card__index").first().click();
    await expect.poll(started).toBe(before + 1);
    // The next player takes a moment: until then nothing more sounds.
    await page.waitForTimeout(400);
    expect(await started()).toBe(before + 1);
  });

  test('with "Game sounds" off no sound file is fetched and nothing sounds', async ({
    page,
  }) => {
    const fetched: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.endsWith(".mp3")) {
        fetched.push(request.url());
      }
    });
    await page.addInitScript(() => {
      const scope = window as unknown as { soundsStarted: number };
      scope.soundsStarted = 0;
      for (const node of [AudioBufferSourceNode, OscillatorNode]) {
        const start = node.prototype.start;
        node.prototype.start = function (...args: [number?]) {
          scope.soundsStarted += 1;
          return start.apply(this, args);
        };
      }
    });
    await page.setViewportSize(PHONE);
    // The sample person has the sounds turned off.
    await page.goto(`${site.url}/sample/hand/c/13/only?lang=en&sounds=0`);
    const card = page.locator('.hand button[aria-label="7 Clubs"]');
    await expect(card).toHaveAttribute("aria-pressed", "true");
    // I play my card, the bots play on, and I get the turn again.
    await card.locator(".playing-card__index").first().click();
    await expect(turnLine(page)).toContainText("Your turn", {
      timeout: 15_000,
    });
    expect(fetched).toEqual([]);
    expect(
      await page.evaluate(
        () => (window as unknown as { soundsStarted: number }).soundsStarted,
      ),
    ).toBe(0);
  });

  // A sound goes with a move that is seen, and one move makes one
  // sound. The Charbarg table draws its picture again on every render:
  // that must not play the sound of the last card again.
  test("in Charbarg each card that is put down, each capture and each deal has one sound, and nothing else sounds", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const scope = window as unknown as { sounds: number; moves: number };
      scope.sounds = 0;
      scope.moves = 0;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        scope.sounds += 1;
        return start.apply(this, args);
      };
      // The moves: a card that slides in, cards that slide to the
      // player who took them, and a deal.
      const seen = new WeakSet<Element>();
      let taking = "";
      const look = () => {
        for (const move of document.querySelectorAll(
          ".cb-table .is-new, .cloth .deal",
        )) {
          if (seen.has(move)) continue;
          seen.add(move);
          scope.moves += 1;
        }
        const table = document.querySelector(".cb-table");
        const now = table?.className.match(/cb-table--to-\w/)?.[0] ?? "";
        if (now !== "" && taking === "") scope.moves += 1;
        taking = now;
      };
      new MutationObserver(look).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
    });
    const counts = () =>
      page.evaluate(() => {
        const { sounds, moves } = window as unknown as {
          sounds: number;
          moves: number;
        };
        return { sounds, moves };
      });
    await page.setViewportSize(PHONE);
    await page.goto(`${site.url}/sample/charbarg/new?seed=quiet&lang=en`);
    // My first tap wakes the sounds. Then the game starts.
    await page
      .getByRole("button", { name: "Fill the seats with bots" })
      .click();
    await page.waitForTimeout(700);
    await page.getByRole("button", { name: "Start the game" }).click();
    // The bots play until it is my turn, and I wait there: the page
    // draws again and again, and nothing moves.
    await expect(turnLine(page)).toContainText("Your turn", {
      timeout: 15_000,
    });
    await page.waitForTimeout(1500);
    const { sounds, moves } = await counts();
    expect(moves).toBeGreaterThanOrEqual(4);
    expect(sounds).toBe(moves);
  });
});
