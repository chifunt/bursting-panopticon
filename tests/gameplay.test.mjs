// Gameplay regression tests: drive the real game (index.html) in muted Chrome.
// Run with `npm test` (needs `npm install` once; uses the installed Google Chrome).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './static-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const days = [1, 2, 3, 4, 5].map(d => JSON.parse(fs.readFileSync(path.join(root, `assets/data/day${d}.json`), 'utf8')));
const authoredEvent = (title) => days.flatMap(d => d.events).find(e => e.title === title);

let server;
let browser;
let baseUrl;

before(async () => {
  server = await serve(root);
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', args: ['--mute-audio'] });
});

after(async () => {
  await browser?.close();
  server?.close();
});

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const openGame = async (options = DESKTOP, setup) => {
  const context = await browser.newContext(options);
  // Never start any audio: the game is played silently.
  await context.addInitScript(() => { HTMLMediaElement.prototype.play = function () { return Promise.resolve(); }; });
  const page = await context.newPage();
  if (setup) await setup(page);
  await page.goto(baseUrl);
  return { context, page };
};

const begin = async (page, touch = false) => {
  const button = page.locator('#menu-screen button');
  await (touch ? button.tap() : button.click());
};

const waitingPin = (page) => page.locator('#markers-container .pin:visible');

// Waits for the next marker, opens its event and returns the event title.
const openNextEvent = async (page, touch = false) => {
  await waitingPin(page).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1100); // the pin drops in with a 1s bounce
  await (touch ? waitingPin(page).first().tap() : waitingPin(page).first().click());
  await page.locator('.event-popup.visible').waitFor();
  return page.locator('.event-popup h2').innerText();
};

const choices = (page) => page.locator('.event-buttons-container button');

const choose = async (page, text) => {
  await choices(page).filter({ hasText: text }).click();
  await page.locator('.event-popup').waitFor({ state: 'hidden' });
};

// Plays (choosing the first enabled option) until the event with `title` is open.
const playUntil = async (page, title, picks = {}) => {
  for (let i = 0; i < 60; i++) {
    const current = await openNextEvent(page);
    if (current === title) return;
    const pick = picks[current];
    if (pick) await choose(page, pick);
    else {
      const enabled = choices(page).and(page.locator(':enabled'));
      await enabled.first().click();
      await page.locator('.event-popup').waitFor({ state: 'hidden' });
    }
  }
  throw new Error(`Never reached "${title}"`);
};

const meters = (page) => page.evaluate(() => Object.fromEntries(
  [...document.querySelectorAll('[id^="resource-"], [id^="reputation-"]')].map(e => [e.id, Number(e.textContent)])
));

test('the clock waits for the day data, so the opening events are never skipped', async () => {
  const { context, page } = await openGame(DESKTOP, (p) => p.route('**/assets/data/*.json', async (route) => {
    await new Promise(r => setTimeout(r, 2500));
    await route.continue();
  }));
  await begin(page);
  assert.equal(await openNextEvent(page), 'The Dawn of a New Reign');
  assert.equal(await page.locator('#current-day').innerText(), 'DAY 1');
  assert.equal(await page.locator('#current-time').innerText(), '07:00');
  await context.close();
});

test('a waiting marker names its location and is the only one that can be opened', async () => {
  const { context, page } = await openGame();
  await begin(page);
  await waitingPin(page).first().waitFor();
  assert.equal(await waitingPin(page).count(), 1);
  assert.equal(await page.locator('#pin-capital').getAttribute('aria-label'), 'Open the event in The Capital');
  // No on-screen "… awaits you" line beside the clock.
  assert.ok(!(await page.locator('body').innerText()).includes('awaits you'));
  // Keyboard players can reach and open it.
  await page.locator('#pin-capital').focus();
  await page.keyboard.press('Enter');
  await page.locator('.event-popup.visible').waitFor();
  await context.close();
});

test('choices show their authored consequences and apply exactly those', async () => {
  const { context, page } = await openGame();
  await begin(page);
  await playUntil(page, 'The Gas Tinkerers Arrive');
  const fund = choices(page).filter({ hasText: 'Fund Their Research Generously' });
  const shown = await fund.locator('.effect').evaluateAll(els => els.map(e => e.title));
  assert.deepEqual(shown, ['Water −10', 'Fat −10', 'Gas Bubbles reputation +3']);
  const declineShown = await choices(page).filter({ hasText: 'Politely Decline' }).locator('.effect').evaluateAll(els => els.map(e => e.title));
  assert.deepEqual(declineShown, ['Gas Bubbles reputation −1']);

  const authored = authoredEvent('The Gas Tinkerers Arrive').buttons[0].outcomes;
  const beforeChoice = await meters(page);
  await choose(page, 'Fund Their Research Generously');
  const afterChoice = await meters(page);
  for (const [name, amount] of Object.entries(authored.resources)) {
    assert.equal(afterChoice[`resource-${name}`] - beforeChoice[`resource-${name}`], amount, name);
  }
  for (const [name, amount] of Object.entries(authored.reputation)) {
    assert.equal(afterChoice[`reputation-${name}`] - beforeChoice[`reputation-${name}`], amount, name);
  }
  assert.equal(await page.locator('#resource-water').getAttribute('data-delta'), '−10');
  await context.close();
});

test('a decision is applied only once, even if Enter is pressed twice', async () => {
  const { context, page } = await openGame();
  await begin(page);
  await playUntil(page, 'Visitors from the Oil Region');
  const oilBefore = (await meters(page))['resource-oil'];
  await choices(page).first().focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.equal((await meters(page))['resource-oil'], oilBefore + 5);
  await context.close();
});

test('later events branch on the authored flags of earlier choices', async () => {
  for (const [pick, expected] of [
    ['Heed the Oracle’s Warning Publicly', 'Vindication of the Oracle'],
    ['Dismiss the Oracle’s Prophecy', 'Growing Unrest about the Oracle’s Silence'],
  ]) {
    const { context, page } = await openGame();
    await begin(page);
    await playUntil(page, 'Oracle’s First Vision');
    await choose(page, pick);
    await playUntil(page, 'Morning Assembly at the Capital');
    await choices(page).first().click();
    assert.equal(await openNextEvent(page), expected);
    assert.equal(await page.locator('#current-time').innerText(), '08:00');
    await context.close();
  }
});

test('full reign: locked choices explain why, the end tally matches, Finish restarts fresh', async () => {
  const { context, page } = await openGame();
  await begin(page);
  await playUntil(page, 'A Plea from the Air Region');
  const invest = choices(page).filter({ hasText: 'Invest in the Shield' });
  assert.equal(await invest.isDisabled(), true);
  assert.equal(await invest.locator('.choice-locked').innerText(), 'Needs 5 Fat (have 0)');
  await choose(page, 'Cannot Spare Those Resources');

  await playUntil(page, 'Final Twilight');
  await choose(page, 'Deliver Your Final Decree');
  await page.locator('#end-screen').waitFor({ state: 'visible', timeout: 30000 });
  const finalMeters = await meters(page);
  const tally = await page.locator('#end-summary li').evaluateAll(items => items.map(li => Number(li.querySelector('strong').textContent)));
  assert.deepEqual(tally, Object.values(finalMeters));

  await page.locator('#end-screen button').click();
  await page.locator('#menu-screen').waitFor({ state: 'visible' });
  await begin(page);
  assert.equal(await openNextEvent(page), 'The Dawn of a New Reign');
  assert.deepEqual(await meters(page), {
    'resource-water': 50, 'resource-gas': 30, 'resource-fat': 40, 'resource-air': 50, 'resource-oil': 40,
    'reputation-air': 0, 'reputation-oil': 0, 'reputation-gas': 0, 'reputation-cavitation': 0,
  });
  await context.close();
});

test('every pin points at its own region of the map at any screen shape', async () => {
  const regionColors = {
    'pin-capital': [200, 160, 140], 'pin-air': [150, 190, 195], 'pin-oil': [230, 190, 60],
    'pin-cavitation': [160, 20, 15], 'pin-gas': [105, 120, 35],
  };
  for (const viewport of [
    { width: 1440, height: 900 }, { width: 2560, height: 1080 }, { width: 1024, height: 768 },
    { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 844, height: 390 },
  ]) {
    const { context, page } = await openGame({ viewport });
    await page.addStyleTag({ content: '#markers-container .pin { display: block !important; }' });
    const samples = await page.evaluate(async () => {
      const map = document.getElementById('map');
      await map.decode();
      const canvas = document.createElement('canvas');
      canvas.width = map.naturalWidth;
      canvas.height = map.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(map, 0, 0);
      const mapRect = map.getBoundingClientRect();
      return [...document.querySelectorAll('#markers-container > div')].map(marker => {
        const tip = marker.getBoundingClientRect();
        const x = Math.round((tip.left - mapRect.left) / mapRect.width * canvas.width);
        const y = Math.round((tip.top - mapRect.top) / mapRect.height * canvas.height) + 8;
        return [marker.id, [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]];
      });
    });
    for (const [id, rgb] of samples) {
      const nearest = Object.entries(regionColors)
        .map(([region, ref]) => [region, ref.reduce((sum, v, i) => sum + (v - rgb[i]) ** 2, 0)])
        .sort((a, b) => a[1] - b[1])[0][0];
      assert.equal(nearest, id, `${id} at ${viewport.width}x${viewport.height} sits on rgb(${rgb})`);
    }
    await context.close();
  }
});

test('on a phone the event is readable and its choices are touch-sized', async () => {
  const { context, page } = await openGame(PHONE);
  await begin(page, true);
  await playUntil(page, 'Visitors from the Oil Region');
  await choices(page).first().tap();
  await page.locator('.event-popup').waitFor({ state: 'hidden' });
  // continue by touch to a two-choice event
  await openNextEvent(page, true);
  await choices(page).first().tap();
  assert.equal(await openNextEvent(page, true), 'The Gas Tinkerers Arrive');
  const layout = await page.evaluate(() => {
    const popup = document.querySelector('.event-popup').getBoundingClientRect();
    return {
      textSize: parseFloat(getComputedStyle(document.querySelector('.event-text-container p')).fontSize),
      buttonHeights: [...document.querySelectorAll('.event-buttons-container button')].map(b => b.getBoundingClientRect().height),
      popupInside: popup.left >= 0 && popup.right <= innerWidth && popup.top >= 0 && popup.bottom <= innerHeight,
      horizontalScroll: document.documentElement.scrollWidth > innerWidth,
    };
  });
  assert.ok(layout.textSize >= 15, `story text is ${layout.textSize}px`);
  assert.ok(layout.buttonHeights.every(h => h >= 44), `choice heights ${layout.buttonHeights}`);
  assert.ok(layout.popupInside, 'event fits on screen');
  assert.ok(!layout.horizontalScroll, 'no sideways scrolling');
  await choices(page).filter({ hasText: 'Politely Decline' }).tap();
  assert.equal((await meters(page))['reputation-gas'], -1);
  await context.close();
});
