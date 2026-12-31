import test from 'node:test';
import assert from 'node:assert/strict';
import { addTo, isClip, isRedgifs, linksIn } from '../js/links.js';

test('finds the links in shared text', () => {
  assert.deepEqual(linksIn('Look at this! https://www.redgifs.com/watch/abc.\nhttps://a.example/b.mp4?x=1&y=2, https://www.redgifs.com/watch/abc'), ['https://www.redgifs.com/watch/abc', 'https://a.example/b.mp4?x=1&y=2']);
  for (const none of ['', null, 'nothing here', 'javascript:alert(1)', 'https://']) assert.deepEqual(linksIn(none), []);
});
test('only RedGIFs itself counts as RedGIFs', () => {
  assert.ok(isRedgifs('https://v3.redgifs.com/watch/abc') && isRedgifs('https://redgifs.com/watch/abc'));
  assert.ok(!isRedgifs('https://notredgifs.com/x') && !isRedgifs('https://redgifs.com.example/x'));
});
test('tells a RedGIFs video from its page', () => {
  assert.ok(isClip('https://media.redgifs.com/Abc.mp4?x=1'));
  for (const no of ['https://www.redgifs.com/watch/abc', 'https://media.redgifs.com/Abc.jpg', 'https://media.redgifs.com.example/a.mp4']) assert.ok(!isClip(no));
});
test('waiting links: no doubles, newest last, old ones go', () => {
  const at = 1e12;
  let list = addTo([], ['a', 'b'], at);
  list = addTo(list, ['a'], at + 5);
  assert.deepEqual(list.map((w) => w.link), ['b', 'a']);
  assert.deepEqual(addTo(list, ['c'], at + 2 + 36e5).map((w) => w.link), ['a', 'c']);
  assert.equal(addTo([], Array.from({ length: 50 }, (_, i) => `${i}`), at).length, 10);
  assert.deepEqual(addTo([null, { link: 4 }], [], at), []);
});
