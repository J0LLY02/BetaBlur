# Handover

Written at V1.5.0. Read this, then `README.md` (what each part is). Update both when something here stops being true.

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
2. Pale blue, pink and white on dark. No flag in the logo, first page or tab icons. Since V1.4 everything is cut from square pixels like the logo (`clip-path` at the top of `style.css`, `--s` is the size of a pixel), and each colour has one job: pink does something, white keeps something, blue goes somewhere, amber takes something away.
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
- Glass: the first outline model can miss a whole body in front of a busy room, and takes bare hips between straps for clothes. `js/whole.js` puts that right: it points the second model (Solid's) at the parts that were found, then takes what has the colour of her own skin. It only asks the second model when something looks missed, so easy clips stay quick. Dark pictures are made lighter before they are looked at (`gainFor`). Judge changes on dark, busy and strappy clips, not only on good ones.
- Glass only works a frame out from its neighbours when next to nothing moves (`STIR`, `LOST` in `js/ghostlooks.js`). Loosening that is quicker, and loses whole hands for a moment. It must never depend on how busy the phone is.
- `bar` in the settings says which parts get the bar with Block bar. The rest are pixelated (`hasBar` in `js/covers.js`). Settings saved before V1.3.4 do not have it, which means all of them.
- The owner wants bars to be thin strips, never big squares, unless the part needs it. Over eyes her eyebrows and nose should show: with the usual cover size the bar is 0.425 as tall as her eyes are apart (`lidBar` in `js/eyes.js`). `STRIP` in `js/covers.js` says how much of each part's box a bar must cover. Never make one so thin that a nipple or genitals could show, unless the person picks a cover size under 100% themself.
- The owner asked for the styles and their settings on the first page, and they must all fit above the big button with one clip on a Pixel 10a. `#look` is the same block on the first page and on the Cover style page of one clip: it moves. `--rest` in `style.css` is the height everything else needs, so change it if a row is added. `tests/home.mjs` checks it.
- Every finished clip gets the BetaBlur logo (`js/badge.js`, `icons/badge.png`) so copies can be traced. On by default, can be moved or turned off, and saved looks leave it alone. People can add their own RedGIFs and X usernames under it. Those stay on their device: never put anyone's name in the code, as it would end up on everybody's clips. It is painted last, over the covers.
- With Block bar, whatever is added by hand or from Quick check is pixelated, never a bar with words: the owner asked for that. Glass's locked cover size and sensitivity only act on bare parts that are found. On clothed clips, 40 to 80 and 100% to 160% gave the same pictures.
- Block bar has two sizes: `barCover` for the bars and `cover` for what it pixelates. Settings saved before V1.4.4 use the old size for both.
- Cover size goes down to 50%. From 100% up, Pixelate fills every block a cover touches, so nothing in the box shows. Under 100% (`tight` in `js/covers.js`) it fills fewer of them, and from 70% down only blocks with their middle in the cover.
- `leaveHim` in `js/covers.js` keeps a cover on her bum off his face and chest when he is behind her. It was only tried on made-up boxes, as there was no clip of it.
- `js/tone.js` leaves out skin that is clearly another colour than her face. It compares two people in the same picture and must never become a guess at anyone's race. It was only tried on made-up pictures.
- PMVs: `js/beat.js` listens to the song, `js/cutlist.js` plans which piece of which clip goes where, `js/join.js` makes the video from that plan. The editor (`js/mix.js`) changes the same plan and `js/reel.js` plays it live, with the effects and words of `js/hits.js` that the video uses too: change them there only, or the editor shows something else than people get. No piece is shorter than `SHORT`, which also keeps flashes under three a second. The owner is learning to make PMVs: one tool per page, and `#learn` explains how. It was only tried with a made-up song, and its speed on a real phone is not known.
- PMV shots: `js/cuts.js` finds where a clip cuts itself, by comparing the pictures that are stored whole and looking closer only where two differ. No piece goes over such a cut if another clip can do it. `js/shotpage.js` is the page where shots are picked; once any is picked, only picked ones go in. On the cleared test clips it found the same cuts as looking at every picture, give or take one. Slow fades are not noticed.
- The editor plays the song through Web Audio, not an `<audio>` element: Chrome jumps to slightly the wrong place in MP3s, which would put it off the beat.
- The picture on the settings pages (`js/preview.js`) is a drawing covered by `makePlan` and `paintFrame`, the same as a clip, so it cannot show something a clip would not get. Only Glass and Solid are drawn by hand there, as they need outlines. Keep it a drawing, never a photo.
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
- Glass: bikini parts seen side-on turn to glass when a bare breast or bum is half seen there, on purpose. Very bright bare legs taken for the room, a thigh very close to the camera or a fast, blurred hand missed by the outline for a look or two, dark rooms greyer. Very dark clips in strong red light are still patchy. Small bits of a skin-coloured curtain beside her, or letters on a busy print, can turn to glass. A printed bikini can still go partly to glass for up to a second while she turns side-on or a hand crosses it.
- Glass: a bum box hides everything in it, clothes too, except where dressed bottoms are clearly seen (`plan.front`) or the bum has been unseen for a while (`guess`): there it only hides skin. Garters can still go to glass for a moment. The detector answers a little differently on a phone, so things can show there and not here: shrinking a clip to half size is a good way to get other answers.
- A fast, blurred hand can show for a tenth of a second. `js/strays.js` finds bits of her the outline misses, by colours that are hers and not the room's. It cannot help where the room beside her has her colour.
- Solid: two models draw each outline, and the second can drop an arm or leg at the edge of the picture. `keepSkin` in `js/body.js` puts bare skin back, but not a red chair or a wall of her colour. A thin line of an arm beside her hair can still show for a moment.
- After a batch of more than 3, changing a Glass or Solid clip by hand first looks for the outline again, as they are not all kept.
- Eyes: YuNet says which way up a face is and about where its eyes are, the face mesh then marks the eyelids. The mesh can be sure of a face that is the wrong way up, so it only counts when YuNet and her body agree (`agree`, `chin` in `js/eyes.js`). It cannot read a head bowed right down, a full side view or a hand over the face: `calmEyes` then keeps the eyes in their place on her head box from the sure looks round it, or from the middle of several unsure ones. In those moments the bar is a bit taller and can sit slightly off. If her eyes are above the picture there is no bar. With hair over the eyes, the rest of the body says which way up the face is; a face alone in the picture is taken to be upright if it is a tie.
- The cage detector has never been tried on real footage, nor has the filled-in Reddit and X page on a real phone.
- `j0lly02.github.io/betablur/` in small letters gives a 404. Nothing in this repo can fix that: it needs a repo called `j0lly02.github.io` with a `404.html` that sends people on, which the owner would have to ask for.

## Next, in the order agreed

1. The bigger detector and Glass on full-length videos, tuned on the owner's PC (Windows, AMD graphics) once it is running.
2. PMVHaven and HypnoTube downloads going straight into Betablur through the Chrome add-on, using the site's own button.
3. More for the PMV editor, if the owner asks: slow motion, moving pieces about, tapping the beat by hand for songs where it is not found well.
4. Covering pictures and videos while browsing.

Parked by the owner: a paid or private version, GIFs, photos and stickers.
