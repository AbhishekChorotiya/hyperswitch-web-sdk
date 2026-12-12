// The playground page against the mock backend: every next-action scenario, split fields, saved
// cards, and the locale and appearance options.
import { expect, test, type Page } from "@playwright/test";

import { fillCombinedCard, typeInto } from "../support/card.js";
import {
  acsFrame,
  cardFrame,
  confirmResult,
  overlayDialog,
  overlayFrame,
  PLAYGROUND,
  startSession,
  type MockScenario,
} from "../support/playground.js";

const pay = async (page: Page): Promise<void> => {
  await page.locator("#pay").click();
};

test.describe("scenarios that finish on the page", () => {
  const succeeding: readonly MockScenario[] = [
    "cards",
    "ddc",
    "three-ds-invoke-frictionless",
    "hidden-iframe",
  ];
  for (const scenario of succeeding) {
    test(`${scenario} succeeds`, async ({ page }) => {
      await startSession(page, { scenario });
      await fillCombinedCard(cardFrame(page));
      await pay(page);
      await expect(confirmResult(page)).toContainText('"status": "succeeded"');
    });
  }

  test("ddc-timeout ends unknown", async ({ page }) => {
    // The SDK reads the payment again with a backoff (8 attempts, about 35 s in all) before it gives up.
    test.setTimeout(100_000);
    await startSession(page, { scenario: "ddc-timeout" });
    await fillCombinedCard(cardFrame(page));
    await pay(page);
    await expect(confirmResult(page)).toContainText('"status": "unknown"', { timeout: 60_000 });
    await expect(confirmResult(page)).toContainText("payment_outcome_unknown");
  });
});

test.describe("3DS challenge overlay", () => {
  test("three-ds-invoke-challenge succeeds after Complete in the ACS frame", async ({ page }) => {
    await startSession(page, { scenario: "three-ds-invoke-challenge" });
    await fillCombinedCard(cardFrame(page));
    await pay(page);
    await expect(overlayDialog(page)).toBeVisible();
    await acsFrame(page).getByRole("button", { name: "Complete" }).click();
    await expect(confirmResult(page)).toContainText('"status": "succeeded"');
    await expect(overlayDialog(page)).toBeHidden();
  });

  test("three-ds-invoke-acs-poll ignores the rogue poll message", async ({ page }) => {
    await startSession(page, { scenario: "three-ds-invoke-acs-poll" });
    await fillCombinedCard(cardFrame(page));
    await pay(page);
    const complete = acsFrame(page).getByRole("button", { name: "Complete" });
    await expect(complete).toBeVisible();
    // A negative check needs real time: the rogue poll (1 s frequency) must not settle the payment.
    // No event marks "ignored", so this is a timed negative check.
    await page.waitForTimeout(2500);
    await expect(overlayDialog(page)).toBeVisible();
    await expect(confirmResult(page)).not.toContainText('"status"');
    await complete.click();
    await expect(confirmResult(page)).toContainText('"status": "succeeded"');
  });

  test("Escape dismisses the challenge: failed, authentication_cancelled", async ({ page }) => {
    await startSession(page, { scenario: "three-ds-invoke-challenge" });
    await fillCombinedCard(cardFrame(page));
    await pay(page);
    await expect(acsFrame(page).getByRole("button", { name: "Complete" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(confirmResult(page)).toContainText('"status": "failed"');
    await expect(confirmResult(page)).toContainText("authentication_cancelled");
    await expect(overlayDialog(page)).toBeHidden();
  });

  test("iframe-redirect shows the redirect page in the overlay", async ({ page }) => {
    await startSession(page, { scenario: "iframe-redirect" });
    await fillCombinedCard(cardFrame(page));
    await pay(page);
    await expect(confirmResult(page)).toContainText('"status": "succeeded"');
    await expect(overlayFrame(page).getByRole("dialog")).toBeHidden();
  });
});

test.describe("redirects that leave the page", () => {
  for (const scenario of ["three-ds", "ddc-required"] as const) {
    test(`${scenario} returns to the playground with a succeeded payment`, async ({ page }) => {
      await startSession(page, { scenario });
      await fillCombinedCard(cardFrame(page));
      await pay(page);
      await expect(page.locator("#return-status")).toContainText('"status": "succeeded"');
      // The query carries the client secret; the page drops it.
      expect(new URL(page.url()).search).toBe("");
    });
  }
});

test.describe("card modes", () => {
  test("split fields pay", async ({ page }) => {
    await startSession(page, { scenario: "cards", mode: "split" });
    await typeInto(page.frameLocator("#split-name iframe"), "ccname", "Test Customer");
    await typeInto(page.frameLocator("#split-number iframe"), "cardnumber", "4242424242424242");
    await typeInto(page.frameLocator("#split-expiry iframe"), "exp-date", "1230");
    await typeInto(page.frameLocator("#split-cvc iframe"), "cvc", "123");
    await pay(page);
    await expect(confirmResult(page)).toContainText('"status": "succeeded"');
  });

  test("a saved card with its CVC pays", async ({ page }) => {
    await startSession(page, { scenario: "customer", mode: "saved" });
    await expect(page.locator("#saved-list input[type=radio]").first()).toBeChecked();
    await typeInto(page.frameLocator("#saved-cvc-field iframe"), "cvc", "123");
    await page.locator("#pay-saved").click();
    await expect(confirmResult(page)).toContainText('"status": "succeeded"');
  });
});

test.describe("locale and appearance", () => {
  test("ar sets lang and dir on the element frame; card inputs stay ltr", async ({ page }) => {
    await startSession(page, {
      scenario: "cards",
      locale: "ar",
      appearance: JSON.stringify({ parts: { label: { fontWeight: 600 } } }),
    });
    const frame = cardFrame(page);
    await expect(frame.locator("html")).toHaveAttribute("lang", "ar");
    await expect(frame.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(frame.locator('input[name="cardnumber"]')).toHaveAttribute("dir", "ltr");
    await expect(frame.locator('input[name="cvc"]')).toHaveAttribute("dir", "ltr");
  });

  test("the card number input never has a value attribute", async ({ page }) => {
    await startSession(page, { scenario: "cards" });
    const number = cardFrame(page).locator('input[name="cardnumber"]');
    await typeInto(cardFrame(page), "cardnumber", "4242424242424242");
    // The mask shows the digits as the property; the attribute must stay absent.
    await expect(number).toHaveValue("4242 4242 4242 4242");
    expect(await number.evaluate((input) => input.hasAttribute("value"))).toBe(false);
  });
});

test("the playground serves the page", async ({ page }) => {
  await page.goto(PLAYGROUND);
  await expect(page.getByRole("heading", { name: "OpenPurchase playground" })).toBeVisible();
});
