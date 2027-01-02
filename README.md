# Betablur

Covers chosen body parts in short video clips. It runs in Chrome on your phone, and clips are never uploaded.

## Using it

The first page has one job: choose clips, tap **Pixelate**, watch the result, then **Save** or **Share**. The styles under the clips change how things are covered, and **Other settings** has the rest. The BetaBlur logo goes on every finished clip: **Logo and names** moves it, turns it off, or adds your RedGIFs and X usernames. The detector can miss things, so always watch the whole clip first. **More** beside a clip opens its own page. **Add or remove covers** there lets you draw round anything it missed or should not have covered. Drawn shapes snap to edges and follow the movement. Then choose **Whole clip**, or **Only part of it** and tap the button when the cover should go. **Settings for this clip** gives one clip its own style, parts, size and sensitivity, which can be copied to other clips.

**Quick check** appears under a finished clip when the detector half saw something, or a cover stopped part way through a shot. It plays each moment and asks whether to cover it. It cannot ask about something it did not see at all.

**Reverse**, in Settings, covers the whole picture and shows only the parts picked there. Picking a cover style puts its best settings on (`STYLE_PRESETS` in `js/presets.js`), which can then be changed, except for Glass, where they stay locked. What is covered, the words and the colour stay as they were. With **Block bar**, **Where the bar goes** picks which parts get the bar and the words; everything else that is covered is pixelated. **Presets** has ready-made ones: one per cover style sets how it looks, one per kind of clip sets what is covered, and one of each can be on together. Your own can be saved there too, for all clips or just one.

**Get ready to post**, under a finished clip, suggests RedGIFs tags and Niches from what is in it, then plans which day to post it to stay inside RedGIFs' limits. The list is under **Find**, **Clips to post**. Once a clip is on RedGIFs, its link can be sent on to Reddit or X with the post filled in. The person always uploads and publishes: the page never signs in anywhere and never asks for a password. The list is kept in the browser. Niches and Reddit groups are a snapshot in `js/niches.js`.

**PMV maker** makes a PMV out of all finished clips and a song: it finds the beat, takes short pieces of every clip with something going on, and cuts them on the drums, faster where the song is loud. Videos added there go in as they are. **Pick your shots** shows every clip split into shots, where it cuts itself and every three seconds or so; tap the good ones and only those go in. With **Cut to the beat** off, or without a song, the clips play one after another. **Edit it** opens the PMV editor: it plays the PMV live, and the piece on the line can be swapped, started at another moment, cut in two, joined to the next or given an effect. Words can come up on the beat, and the whole thing can be mixed again, slower, faster or from another part of the song. **How to make a good PMV** is a short guide.

For a video over 90 seconds, choose **Cover all of it** or **Pick a part**. On a phone, whole long videos can use Pixelate, Blur or Block bar, but not Glass or Solid. A computer can use them all. Covers cannot be drawn on them. They are made in 30 second parts kept in the browser's private storage, so if the app closes, choose the same video again and it carries on. Unfinished ones are cleared after 3 days.

**Never cover men** (on by default) keeps covers off men's genitals and chests, and off faces that look male. Where he overlaps something covered, his outline is cut out of the cover. If his outline is unclear, her genitals stay covered. It works from body parts and from colours that differ from what is around them, for all men alike. Bare skin that is clearly another colour than her face, lighter or darker, is taken as not hers and left alone (`js/tone.js`), except genitals. That needs her face in view.

**Glass** turns skin and face to clear glass and leaves hair and clothes alone. The room bends through it, and her own light and shade become shine, so her shape still reads but no skin is left. Ticked parts turn to glass even where the skin outline misses them, unless the spot is clearly clothed, such as a bikini top. What she is known to wear is remembered by its colours for a second or two, so a hand in front or a face printed on a top does not turn it to glass. It needs a graphics chip. Glass uses its own best settings (`FOR_GLASS` in `js/covers.js`) and locks them. What was ticked before comes back with any other style. **Solid** hides the whole body in one colour. With Solid, **Keep head** leaves her head showing.

**Find** has the sites. **RedGIFs**, **PMVHaven** and **HypnoTube** open those sites in Chrome, where you can stay logged in. PMVHaven and HypnoTube have their own download buttons for members. The **RedGIFs downloader** page shows ripredgifs.com inside the app. Nothing is loaded from it until you open that page, and it cannot see your clips.

**Favourites** keeps a list of names with stars, moods and a link, and searches each site for them. The board of moods opens onto the people in each, and each person has a page. A mood can be put on a whole pasted list at once. It is stored only in the browser, never in this repository.

## What is in here

| Path | What it is |
| --- | --- |
| `index.html`, `style.css`, `js/` | The site. There is no build step. Each page is a `data-page` section in `index.html`, opened by a link such as `#style`, so the phone's back button works (`js/pages.js`). |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home screen, offline use, and sharing in from the gallery. The app opens with no internet after one visit; what finds the parts is kept the first time a clip is made. |
| `icons/logo-*.png` | The logo: an AI-made drawing of nobody real, with the name on a block bar |
| `models/320n.onnx` | Detector from the `nudenet` 3.4.2 PyPI package. Its licence file is AGPL-3.0. |
| `models/640m.onnx` | The bigger NudeNet detector, for computers only. AGPL-3.0. Weights stored as 16-bit. |
| `models/320n.tflite` | The same model for the quicker engine, converted with onnx2tf, weights stored as 16-bit |
| `models/yunet-eyes.onnx` | Eye finder: YuNet 2023mar from OpenCV Zoo (MIT), changed only to accept any picture size |
| `models/face-mesh.onnx` | Marks the eyelids on a face: MediaPipe Face Mesh V2 from Google (Apache 2.0, licence text in `TOUCH-OUTLINE-LICENSE`), converted to ONNX with its weights as they were |
| `models/cage.onnx` | Tells a chastity cage from everything else, so it is never covered: TinyCLIP ViT-8M/16 from Microsoft (MIT) with one extra layer trained on shop photos of cages. Stored as 8-bit. |
| `models/touch-outline.tflite`, `.onnx` | Outlines what you tap: MediaPipe magic_touch from Google (Apache 2.0). The big layers of the TFLite file are stored as 8-bit; the other was converted to ONNX and to 16-bit |
| `models/body-outline.tflite`, `.onnx` | Tells people from the room, and heads from bodies: MediaPipe selfie_multiclass_256x256 from Google (Apache 2.0). The big layers of the TFLite file are stored as 8-bit; the other was converted to ONNX and to 16-bit |
| `models/body-outline-32.onnx` | The same, still stored as 16-bit but working in 32-bit, for graphics chips without 16-bit numbers |
| `models/selftest.json` | Known answers used to check the phone's graphics chip gives correct results |
| `lib/litert/` | LiteRT.js 2.6.0 from Google (Apache 2.0): runs the `.tflite` models on the main chip. Changed so it loads in a module worker and leaves the graphics chip alone. |
| `lib/ort/` | onnxruntime-web 1.31.1 (MIT): graphics chip, eye finder, and older versions of Chrome |
| `lib/mediabunny/` | mediabunny 1.66.8 (MPL-2.0), source at https://github.com/Vanilagy/mediabunny |
| `lib/aac-encoder/` | @mediabunny/aac-encoder 1.66.8 (MPL-2.0, with FFmpeg licences inside). Its import path was changed to point at `lib/mediabunny/`. |
| `tests/` | `node --test tests/*.test.mjs`, and `tests/browser.mjs` for real Chrome runs. `tests/clips.py` makes safe test clips and `tests/all.sh` runs everything with them. |
| `docs/HANDOVER.md` | Read this first: the rules, how to test, known weak spots and what is next |

Change the version in `sw.js` whenever something in `lib/`, `models/` or `icons/` changes. Never commit video clips.

`node tests/hides.mjs <chrome>` paints every simple style over pure noise and checks none of it shows through.

The browser tests act as a Pixel 10a (`tests/phone.mjs`), or as a computer with `DEVICE=computer`. `node tests/layout.mjs <chrome> <outDir> <short clip> <long clip>` opens every page at several text and display sizes and looks for anything cut off.

## The RedGIFs button

**Find**, then **RedGIFs button**, sets up a "Send to Betablur" button on RedGIFs. On a computer it is a small Chrome add-on (`extension/`), which passes the clip to an open Betablur page, or opens one. On a phone it is a bookmark that loads `js/phone-button.js` from this site, finds the clip and opens the Share menu with a link to it, which the app then fetches from RedGIFs itself (Chrome on Android loses files shared to installed web apps). Both use `extension/redgifs.js`, which asks RedGIFs for the clip from its own page. Nothing goes anywhere else.

After changing `extension/`, run `python3 tests/zip.py` to pack it again. `node tests/button.mjs <chrome> <outDir> <short clip>` tests both kinds against a stand-in RedGIFs.

## On a computer

The same site, with the tabs down the side, dropping in of clips and folders, and **Save all**. If the graphics chip is quick enough (80 ms a look), the bigger `640m` detector looks at every picture as well as the small one, and both answers are used. It is never downloaded on a phone. `node tests/big.mjs <chrome> <clip>` tests it on a pretend graphics chip, which takes minutes.

## Sharing in

The app is in Android's Share menu. A shared video is added to the clips. A shared RedGIFs link opens the downloader page with the link filled in, and more links add up there until videos are added or an hour passes. If the app is open already, sharing leaves the clips in it alone. `node tests/share.mjs <chrome> <outDir> <short clip>` tests this.
