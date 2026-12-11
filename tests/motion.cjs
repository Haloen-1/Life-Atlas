const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

async function check(page) {
  const bundle = process.env.ATLAS_PREVIEW;
  const file = path.join(bundle || path.resolve(__dirname, ".."), "index.html");
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(pathToFileURL(file).href);
  if (bundle) {
    assert.equal(await page.title(), "Life Atlas Preview");
    assert.equal(await page.evaluate(() => STORAGE_KEY), "life-atlas-preview-state-v1");
  }
  const settings = async () => {
    await page.locator("#studioLauncher").click();
    await page.locator("[data-studio-tab=settings]").click();
  };
  const primary = page.locator("#addRootTopic");
  const style = (el, name) => el.evaluate((node, key) => getComputedStyle(node).getPropertyValue(key), name);
  const settle = el => el.evaluate(async node => {
    await Promise.all(node.getAnimations().map(animation => animation.finished));
  });
  const hover = async (el, enabled) => {
    await el.page().mouse.move(1, 1);
    await settle(el);
    const before = await style(el, "background-image");
    await el.hover();
    await settle(el);
    assert.equal(await style(el, "background-image") !== before, enabled, String(el));
  };
  const shell = page.locator(".app-shell");
  assert.equal(await style(shell, "animation-name"), "atlas-reveal");
  assert.equal(await style(page.locator("#backButton:disabled"), "background-image"), "none");
  await hover(primary, true);
  await page.mouse.down();
  await settle(primary);
  assert.equal(await style(primary, "scale"), "0.985");
  await page.mouse.move(1, 1);
  await page.mouse.up();
  await hover(page.locator(".app-nav-item.active"), true);
  await hover(page.locator("#studioLauncher"), true);
  await settings();
  await page.locator("#motionToggle").uncheck();
  await page.locator("#hoverShadingToggle").uncheck();
  await page.reload();
  await hover(primary, false);
  assert.equal(await style(shell, "animation-name"), "none");
  await settings();
  assert.equal(await page.locator("#motionToggle").isChecked(), false);
  assert.equal(await page.locator("#hoverShadingToggle").isChecked(), false);
  await page.locator("#hoverShadingToggle").check();
  await page.reload();
  await hover(primary, true);
  assert.equal(await style(shell, "animation-name"), "none");

  await settings();
  await page.locator("#motionToggle").check();
  await page.locator("#appThemeSelect").selectOption("night", { force: true });
  await page.reload();
  assert.equal(await style(shell, "animation-name"), "atlas-reveal");
  await hover(primary, true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await style(shell, "animation-name"), "none");
  await hover(primary, true);
  assert(parseFloat(await style(primary, "transition-duration")) === 0);
  await page.locator("#quickCaptureLauncher").click();
  const opened = page.waitForEvent("popup");
  await page.locator(".quick-pop").click();
  const popup = await opened;
  await hover(popup.locator(".quick-close"), true);
  await settings();
  await page.locator("#hoverShadingToggle").uncheck();
  await popup.waitForFunction(() => !document.body.classList.contains("hover-shading"));
  await hover(popup.locator(".quick-close"), false);
  await page.goto(pathToFileURL(file).href + "#journal");
  const journalMotion = async enabled => {
    await page.locator("#journalBody").fill("Motion check");
    const dateChanged = await page.evaluate(() => {
      document.querySelector("#journalPreviousDay").click();
      return document.querySelector("#journalBody").getAnimations().some(a => a.id === "journal-change");
    });
    assert.equal(dateChanged, enabled);
    const star = page.locator("#journalStar");
    if (await star.getAttribute("aria-pressed") === "true") await star.click();
    await star.click();
    assert.equal(await style(page.locator("#journalStar"), "animation-name"),
      enabled ? "atlas-star-in" : "none");
    await page.locator('[data-schedule-view="library"]').click();
    assert.equal(await style(page.locator("#journalLibrary"), "animation-name"),
      enabled ? "atlas-content-in" : "none");
    const zoomChanged = await page.evaluate(() => {
      document.querySelector("#libraryZoom button:not(.active)").click();
      return document.querySelector("#libraryEntries").getAnimations().some(a => a.id === "journal-change");
    });
    assert.equal(zoomChanged, enabled);
    await page.locator('[data-schedule-view="journal"]').click();
  };
  await journalMotion(false);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await journalMotion(true);
  await settings();
  await page.locator("#motionToggle").uncheck();
  await page.reload();
  await journalMotion(false);
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    page.setDefaultTimeout(8000);
    await check(page);
    console.log("PASS: hover, press, view transitions, separate saved preferences, night theme, reduced motion and pop-out.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
