# Handover

Written at V1.3.3. Read this, then `README.md` (what each part is). Update both when something here stops being true.

## What it is

Betablur covers chosen body parts in short adult clips, entirely in the browser. A static GitHub Pages site with no server and no build step: https://j0lly02.github.io/BetaBlur/ (capitals matter). Pages publishes `main` about a minute after a merge.

The owner is not a programmer and mostly works from a phone. Replies should be short, plain, numbered and linked. They merge pull requests themselves, on the phone.

## Rules that must not break

**Privacy and safety**
1. Clips never leave the device. Nothing is uploaded, and the page never signs in, posts or publishes anywhere. The person does that.
2. No clips, frames or photos of people in the repo, in issues or in pull requests. This repo is public.
3. No names, emails or account details in commits, files or requests to other services. Commits use `Claude <noreply@anthropic.com>`.
4. Never ask for or use a password. Don't get round logins, age gates or download limits on other sites.
5. All models and libraries stay in the repo, with licences that allow paid use. No CDN.

**Covering**
1. If unsure, cover it. Keep covering for half a second after a part is lost, within a shot.
2. Handle one frame at a time, so a phone does not run out of memory.
3. Keep the sound, length and picture quality.
4. Men are left alone by default. Trans women: breasts are covered, the rest is not ("Only cover boobs in this scene" in the editor). Chastity cages are never covered, and the app does not mention that rule.
5. Clothed parts are only covered if ticked under "Covered by clothes".
6. Glass keeps hair and clothes, and must not lose quality or detection to go faster.

**Look**
1. Minimal: more pages rather than more buttons on one page. Plain words.
2. Pale blue, pink and white on dark. No flag in the logo, first page or tab icons.
3. Made for a Pixel 10a first (`tests/phone.mjs`). The computer version is the same site with extras.
4. Errors say what to do next, and can be copied.

## Working on it

- Branch from `main`, open a pull request, never push to `main`. If `gh pr create` fails, use `gh api repos/J0LLY02/BetaBlur/pulls -f title=… -f head=… -f base=main -F body=@file`.
- Bump `VERSION` in `js/app.js` every release. Change `FILES` in `sw.js` only when an existing file in `lib/`, `models/` or `icons/` changes.
- Browser storage keys start with `clip-cover-`, the old name. Renaming them would lose people's favourites and settings.
- After changing `extension/`, run `python3 tests/zip.py`.
- A new file in `js/` also goes in `SMALL` in `sw.js`, so the app opens with no internet. A test checks this.
- Each open window keeps its finished clips in a folder of its own and holds a lock of the same name (`js/app.js`, `js/worker.js`). Never delete a `finished-…` folder without checking its lock: that is how a second window used to wipe the first one's clips.
- What Glass takes for skin, hair, room or clothes is put right in `js/steady.js`. Every rule there errs towards glass. If you change one, compare old and new on real clips and look for skin that is no longer covered, not only at the numbers.
- Glass only works a frame out from its neighbours when next to nothing moves (`STIR`, `LOST` in `js/ghostlooks.js`). Loosening that is quicker, and loses whole hands for a moment. It must never depend on how busy the phone is.
- `LOOKAHEAD` in `js/covers.js` limits how far ahead any covering rule may look, because clips are saved while still being looked through.

## Testing

```
pip install scikit-image pooch pillow
python3 tests/clips.py /tmp/clips
tests/all.sh /opt/pw-browsers/chromium /tmp/clips /tmp/out          # everything
tests/all.sh /opt/pw-browsers/chromium /tmp/clips /tmp/out "ui roam" # some
```

`tests/update.mjs <chrome> <copy of the old version> <this folder>` checks that people on the old version move to the new one. `tests/big.mjs` checks the computer-only detector and takes minutes.

Tests use safe made-up clips. Never test with real nudity. Before looking at any clip someone sends, run a detector over it and look only at frames that are clearly clothed. Look at finished pictures as well as numbers: several bugs passed every number.

`tests/sturdy.mjs` is the one for awkward moments: Stop, a crash, two windows, no internet, many clips.

There is no real phone or graphics chip here, so real speeds come from the owner's **Copy timings**. On their phone (8 GB, 8 cores), V1.3 took 46 seconds for a 14 second clip in Solid, and 65 in Glass with the app off screen for 30 of them. Both chips shared the outlines each time.

## Known weak spots

- A top that really is unclear can go either way. Ties are settled by the rest of the shot, up to 3 seconds either side (`leaveCleavage`). Sensitivity above 70 covers every tie.
- Bums are still wrongly covered now and then on clothed clips, at around one look in five on two older test clips (not on the four used for V1.3). The clothes rule does not touch them on purpose.
- Glass: bikini parts seen side-on turn to glass when a bare breast or bum is half seen there, on purpose. Very bright bare legs taken for the room, a thigh very close to the camera or a fast, blurred hand missed by the outline for a look or two, dark rooms greyer. A printed bikini can still go partly to glass for up to a second while she turns side-on or a hand crosses it.
- Glass: a bum box hides everything in it, clothes too, except where dressed bottoms are clearly seen (`plan.front`) or the bum has been unseen for a while (`guess`): there it only hides skin. Garters can still go to glass for a moment. The detector answers a little differently on a phone, so things can show there and not here: shrinking a clip to half size is a good way to get other answers.
- Glass: a few fingers moving fast over a pale wall can be missed by the outline even when it looks, and a fast, blurred hand can show for a tenth of a second.
- Solid: two models draw each outline, and the second can drop an arm or leg at the edge of the picture. `keepSkin` in `js/body.js` puts bare skin back, but not a red chair or a wall of her colour. An arm half hidden behind her hair can still show a strip for a few tenths of a second, in Glass too: neither model is sure of it.
- After a batch of more than 3, changing a Glass or Solid clip by hand first looks for the outline again, as they are not all kept.
- Side-on faces: the eye bar can miss for a moment. With hair over the eyes, the rest of the body says which way up the face is; a face alone in the picture is taken to be upright if it is a tie.
- The cage detector has never been tried on real footage, nor has the filled-in Reddit and X page on a real phone.
- `j0lly02.github.io/betablur/` in small letters gives a 404. Nothing in this repo can fix that: it needs a repo called `j0lly02.github.io` with a `404.html` that sends people on, which the owner would have to ask for.

## Next, in the order agreed

1. The bigger detector and Glass on full-length videos, tuned on the owner's PC (Windows, AMD graphics) once it is running.
2. PMVHaven and HypnoTube downloads going straight into Betablur through the Chrome add-on, using the site's own button.
3. A proper PMV editor: timeline, trimming, cutting to the beat.
4. Covering pictures and videos while browsing.

Parked by the owner: a paid or private version, GIFs, photos and stickers.
