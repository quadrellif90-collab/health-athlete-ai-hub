import test from 'node:test';
import assert from 'node:assert/strict';
import { viewportAppHeight, scrollShellToTop } from '../web/src/shell-scroll.mjs';

test('altezza del guscio: segue il visual viewport (tastiera compresa)', () => {
  assert.equal(viewportAppHeight({ height: 844.4 }, 932), 844);
  assert.equal(viewportAppHeight({ height: 0 }, 932), 932);
  assert.equal(viewportAppHeight(null, 667), 667);
  assert.equal(viewportAppHeight(null, undefined), null);
  assert.equal(viewportAppHeight({ height: -5 }, 0), null);
});

test('torna in cima all’area del guscio e non muove la pagina', () => {
  const main = { scrollTop: 420 };
  const doc = { querySelector: (selector) => (selector === '.main' ? main : null) };
  let pageScrolled = 0;
  const win = { scrollY: 0, scrollTo: () => { pageScrolled += 1; } };
  assert.equal(scrollShellToTop(doc, win), true);
  assert.equal(main.scrollTop, 0);
  assert.equal(pageScrolled, 0, 'la pagina non scorre: il guscio è fisso');

  const deskMain = { scrollTop: 0 };
  const deskDoc = { querySelector: () => deskMain };
  const deskWin = { scrollY: 300, scrollTo: () => { pageScrolled += 1; } };
  assert.equal(scrollShellToTop(deskDoc, deskWin), true);
  assert.equal(pageScrolled, 1, 'su desktop scorre la pagina');
  assert.equal(scrollShellToTop(null, null), false);
});
