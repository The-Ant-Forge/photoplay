# PhotoPlay

Photos tossed onto a table, one after another, until they pile up like a stack of old prints. It is a web page that runs entirely in your browser, inspired by the Photo Montage effect in BackBot, a Windows wallpaper changer from 1998.

## Using it

- **Your own photos:** open the options, add a folder, and every photo in it is used. Folders inside it are ignored. Add as many as you like and pick which one to show; the red cross takes one off the list without touching the photos. Your photos never leave your device.
- **Family photos:** these need the family password. You only type it once on each device.
- **Look closer:** click or tap a photo to pick it up. Click again to toss it back. Swipe it left for the next photo, or right for the one before.

| Key | What it does |
|---|---|
| Space | Pause or resume |
| Right arrow | Next photo |
| C | Clear the desk |
| F | Full screen |
| O | Options |
| Esc | Put the open photo back |
| Shift | Show the open photo's file name |

Chrome and Edge on a computer remember your folders for next time. Other browsers ask for them on each visit, and on phones you may pick photos instead of a folder.

## Developing

Needs Node 26 and pnpm.

```
pnpm install --frozen-lockfile
pnpm dev          # work on the page
pnpm test         # quick tests
pnpm e2e          # tests in Chrome, Firefox and Safari's engine
pnpm build        # make the site in dist
```

The browser tests need `pnpm exec playwright install chromium firefox webkit` once.

## Publishing photos

1. Copy `publish.config.example.json` to `publish.config.json` and list your libraries and backgrounds. Backgrounds go in a `Backgrounds` folder inside your photos folder. Mark any you do not have the right to share as `localOnly`.
2. Run `pnpm library`. It asks for a password, then shrinks the photos, removes hidden details such as location, and locks them.
3. Run `pnpm deploy:site`. It checks that nothing private is readable before putting the site online.

Your photos, the settings file and the locked copies are all ignored by git.

The locked files can be downloaded by anyone, so someone could keep guessing the password for as long as they like. Use a long one, such as four unrelated words. If you change it, publish again; copies people have already saved cannot be recalled.

## Credits

HEIC photos are opened with [heic-to](https://github.com/hoppergee/heic-to) (LGPL-3.0), which uses libheif. Photo dates are read with [exifr](https://github.com/MikeKovarik/exifr) (MIT).
