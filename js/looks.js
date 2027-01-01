// Saved looks: whole sets of settings with a name, kept in this browser. And the ready-made ones.
import { $, el, goBack, linkTo, onPage, refreshPage, say } from './pages.js';
import { CLIP_PRESETS, STYLE_PRESETS, presetOn, withPreset } from './presets.js';
import { inShort, keepLogo, sameSettings, settingsNow, tidy, useSettings } from './settings.js';

const KEY = 'clip-cover-looks';
let looks = [];
try { looks = JSON.parse(localStorage.getItem(KEY)).filter((l) => typeof l?.name === 'string' && l.settings).map(({ name, settings }) => ({ name, settings: tidy(settings) })); } catch { /* none yet */ }
function keep(list) {
  looks = list;
  try { localStorage.setItem(KEY, JSON.stringify(looks)); } catch { say('Chrome could not save that. Its storage may be off or full.'); }
}

/** `openFor(id)` points the settings at one clip; `leave` lets go of it. */
export function setUpLooks(openFor, leave) {
  const row = (look, onclick, end) => {
    const b = el('button', { className: 'row' }, el('span', {}, el('strong', { textContent: look.name }), el('small', { textContent: look.does || inShort(look.settings) })), end);
    b.onclick = onclick;
    return b;
  };
  const isOn = () => el('span', { className: 'now', textContent: 'On' });
  for (const [page, presets] of [['best', STYLE_PRESETS], ['kinds', CLIP_PRESETS]]) {
    onPage(page, (id) => {
      if (openFor(id) === false) return false;
      const now = settingsNow();
      $(`${page}-list`).replaceChildren(...presets.map((p) => row(p, () => {
        const swap = p.set.parts && now.style === 'glass';
        const undo = useSettings(withPreset(now, p));
        refreshPage(page);
        say(`${p.name} is on${id ? ' for this clip' : ''}.${swap ? ' Glass picks its own parts, so the style is Pixelate now.' : ''}`, () => { undo(); refreshPage(page); });
      }, presetOn(now, p) && isOn())));
    }, leave);
  }
  onPage('looks', (id) => {
    if (openFor(id) === false) return false;
    const now = settingsNow();
    for (const [page, presets] of [['best', STYLE_PRESETS], ['kinds', CLIP_PRESETS]]) $(`${page}-now`).textContent = presets.find((p) => presetOn(now, p))?.name || '';
    $('looks-list').replaceChildren(...looks.map((look) => row(look, () => {
      const undo = useSettings(keepLogo(look.settings, now));
      refreshPage('looks');
      say(`${look.name} is on${id ? ' for this clip' : ''}.`, () => { undo(); refreshPage('looks'); });
    }, sameSettings(keepLogo(look.settings, now), now) && isOn())));
    $('looks-none').hidden = looks.length > 0;
    $('looks-remove').hidden = !looks.length;
    $('looks-remove').href = linkTo('unlook', id);
    $('look-name').placeholder = inShort(now);
  }, leave);
  onPage('unlook', () => {
    if (!looks.length) return false;
    $('unlook-list').replaceChildren(...looks.map((look) => row(look, () => {
      const before = looks;
      keep(looks.filter((l) => l !== look));
      if (looks.length) refreshPage('unlook');
      else goBack();
      say(`${look.name} is deleted.`, () => { keep(before); refreshPage('unlook'); refreshPage('looks'); });
    }, el('span', { className: 'now', textContent: 'Delete' }))));
  });
  $('look-add').onsubmit = (e) => {
    e.preventDefault();
    const settings = structuredClone(settingsNow());
    const name = $('look-name').value.trim() || inShort(settings);
    const old = looks.some((l) => l.name === name);
    keep([...looks.filter((l) => l.name !== name), { name, settings }]);
    $('look-name').value = '';
    $('look-name').blur();
    refreshPage('looks');
    say(old ? `${name} is updated.` : `${name} is saved.`);
  };
}
