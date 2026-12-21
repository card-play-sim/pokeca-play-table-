"""Binary (のぞむ/のぞまない) choice buttons in real Chromium.

Optional effects such as かぎづめハント ask a two-option question
(山札から選ぶ / 選ばない). The two options must render as large,
easy-to-tap buttons (at least 48px tall, nearly the full sheet width),
not as small card-shaped tiles in the card grid. Regression coverage
for the report that the choice frame was too small to tap reliably.
"""
import asyncio, os
from playwright.async_api import async_playwright

URL = os.environ.get('POKECA_TEST_URL', 'http://127.0.0.1:8765')

SETUP = r'''
async () => {
  const E = Pokeca;
  const manifest = await (await fetch('data/reference-effects/plans.json')).json();
  const byId = new Map(manifest.records.map(r => [r.officialCardId, r]));
  const print = (id, count) => { const r = byId.get(id); return {name: r.deckName, category: r.category, count, referenceOfficialCardId: id}; };
  const deckA = {id: 'deck-a', name: 'デッキA', cards: [print('50400', 4), print('45770', 4), print('49263', 4), print('49460', 48)]};
  const deckB = {id: 'deck-b', name: 'デッキB', cards: [print('45202', 4), print('46559', 4), print('45770', 4), print('49463', 48)]};
  let seed = 101; const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const result = E.createReferenceValidationMatch({decks: [deckA, deckB]}, {rng, firstPlayer: 'you', startingBench: {you: [], ai: []}});
  if (!result.ok) throw Error('match creation failed');
  const g = result.game;
  const port = E.createUIPort({getGame: () => g, setGame: () => {}});
  for (let i = 0; i < 10 && g.pendingReferenceChoice; i++) {
    const actor = g.pendingReferenceChoice.playerId;
    const legal = E.getLegalActions(g, actor);
    const choice = legal.actions.find(a => a.type === 'resolve_reference_choice') || legal.actions[0];
    const used = port.dispatch(actor, choice);
    if (!used.ok) throw Error('pending choice resolve failed');
  }
  const you = g.players.find(p => p.id === 'you'), ai = g.players.find(p => p.id === 'ai');
  const becomePrint = (mon, r) => {
    mon.name = r.name; mon.species = r.name; mon.hp = r.facts.hp; mon.damage = 0;
    mon.basic = r.facts.basic; mon.stage = r.facts.stage;
    mon.validationReference = {officialCardId: r.officialCardId, officialName: r.name, set: r.set, cardNumber: r.cardNumber, sourceSha256: r.source.sha256, imageSourceUrl: r.imageSourceUrl, adopted: false};
    mon.energyCards = []; mon.tools = [];
    return mon;
  };
  const mon = becomePrint(you.active, byId.get('50400'));
  for (let i = 0; i < 2; i++) {
    const idx = you.deck.findIndex(c => c.kind === 'energy');
    if (idx < 0) throw Error('energy available in deck');
    mon.energyCards.push(you.deck.splice(idx, 1)[0]);
  }
  becomePrint(ai.active, byId.get('50400'));
  g.turnPlayer = 'you'; g.turnNumber = 3;
  const loaded = PokecaMobile.port.loadGame(g);
  if (!loaded.ok || loaded.viewError) throw Error(JSON.stringify(loaded));
  const snap = PokecaMobile.port.getSnapshot();
  return {hand: snap.players[0].hand.length, opponentDamage: snap.players[1].active.damage || 0};
}
'''


async def snap(page):
    return await page.evaluate('PokecaMobile.port.getSnapshot()')


async def open_binary_choice(page):
    await page.locator('#attack-button').tap()
    await page.locator('#quick-actions button', has_text='かぎづめ').first.tap()
    await page.locator('#selection-cards.binary-choice-grid').wait_for(timeout=10000)


async def measure_binary_buttons(page):
    grid = await page.locator('#selection-cards').bounding_box()
    boxes = {}
    for choice_id in ('search', 'skip'):
        box = await page.locator(f'#selection-cards [data-selection-id="{choice_id}"]').bounding_box()
        assert box, f'{choice_id} button has a layout box'
        assert box['height'] >= 48, f'{choice_id} button height {box["height"]}px is at least 48px'
        assert box['width'] >= grid['width'] * 0.8, f'{choice_id} button width {box["width"]}px spans the sheet (grid {grid["width"]}px)'
        boxes[choice_id] = box
    confirm = await page.locator('#selection-confirm').bounding_box()
    assert confirm['height'] >= 48, f'confirm button height {confirm["height"]}px is at least 48px'
    return boxes


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
        device = dict(p.devices['Pixel 5']); device.pop('default_browser_type', None)
        context = await browser.new_context(**device, service_workers='block')
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded')
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')

        # Decline: both options are large, the chosen state is visible,
        # and declining adds no cards while the attack still lands.
        info = await page.evaluate(SETUP)
        await open_binary_choice(page)
        await measure_binary_buttons(page)
        skip = page.locator('#selection-cards [data-selection-id="skip"]')
        await skip.tap()
        assert await skip.get_attribute('aria-pressed') == 'true', 'decline option shows selected state'
        check = skip.locator('.binary-choice-check')
        assert await check.is_visible(), 'selected state is shown with a check label, not color alone'
        await page.locator('#selection-confirm').tap()
        await page.locator('#confirm-ok').tap()
        await page.wait_for_function(
            'PokecaMobile.port.getSnapshot().players[1].active.damage===150', timeout=10000)
        state = await snap(page)
        # The AI turn may already be over by the time the damage is
        # observed; then the player's turn draw accounts for one card.
        drawn = 1 if state.get('turnPlayer') == 'you' else 0
        assert len(state['players'][0]['hand']) == info['hand'] + drawn, \
            'declining the search adds no cards'

        # Accept: choose the search, then pick one card from the deck.
        info = await page.evaluate(SETUP)
        await open_binary_choice(page)
        await measure_binary_buttons(page)
        await page.locator('#selection-cards [data-selection-id="search"]').tap()
        await page.locator('#selection-confirm').tap()
        await page.locator('#selection-cards button:not([disabled])').first.wait_for(timeout=10000)
        await page.locator('#selection-cards button:not([disabled])').first.tap()
        await page.locator('#selection-confirm').tap()
        await page.locator('#confirm-ok').tap()
        await page.wait_for_function(
            'PokecaMobile.port.getSnapshot().players[1].active.damage===150', timeout=10000)
        state = await snap(page)
        drawn = 1 if state.get('turnPlayer') == 'you' else 0
        assert len(state['players'][0]['hand']) == info['hand'] + 1 + drawn, \
            'accepting the search adds the chosen card'

        # 320px width: buttons stay tappable and the sheet does not overflow.
        narrow = await browser.new_context(
            viewport={'width': 320, 'height': 568}, has_touch=True, is_mobile=True,
            service_workers='block')
        narrow_page = await narrow.new_page()
        narrow_page.on('pageerror', lambda e: errors.append(str(e)))
        await narrow_page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded')
        await narrow_page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')
        await narrow_page.evaluate(SETUP)
        await open_binary_choice(narrow_page)
        await measure_binary_buttons(narrow_page)
        overflow = await narrow_page.evaluate(
            'document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth')
        assert overflow <= 0, f'no horizontal overflow at 320px (overflow {overflow}px)'

        assert not errors, f'no page errors: {errors}'
        print('PASS binary choice buttons are large, selectable, and fit 320px')


if __name__ == '__main__':
    asyncio.run(main())
