# XY Colour

Recolour OP-XY screens in your browser: open-xy's machines, and once you connect your own XY, its
own screens (instruments, effects, menus) and the open-xy machines installed on it. Supports open-xy today; open-field support is coming soon.

Everything happens in the page. Nothing you open leaves your browser.

## Use it

1. Open the page: every open-xy machine (its base set and the community instruments, effects and
   players) is listed in groups, its own screen code running, with knobs to turn.
2. Pick themes on the right: for every screen, the one you are on, or the ones you tick on the
   left. Drag a knob swatch from any theme onto a knob row (or use its ⋯ menu) to borrow that
   knob's colours.
3. **Save pack** writes one JSON file for the whole pack. **Open pack** replaces the pack in the
   page with that file. Sending screens to an XY is **Send to XY**, in the browser.

### Connect your XY

**Connect your XY** reads its screens (Chrome or Edge on a Mac, or a copy of its
`content/display` folder). The list then fills its XY groups and stars the open-xy machines on it. Only screens already on your XY
are sent: nothing is installed.

1. Put the XY in file transfer mode: switch it off, hold **COM** while switching it on, press
   **track 3** ("dev menu", which open-xy turns on), then **track 2** ("mtp file transfer (mac)").
2. **Read from the XY**.
3. **Send to XY**. It prepares the screens, then writes them. Restart the XY to see it.

Each screen Send replaces is kept in this browser before it is touched. Only `content/display/*.svg`
is ever written. **Restore originals** puts back everything the page replaced. The **Stock** theme
leaves every screen in its own colours.

If your XY has OP-1 Field engines installed with open-xy (0.0.8 or later), they appear in a group
of their own, along with two presets, **Field colours** and **Field classic**, made from the OP-1
Field's colour values (listed in `src/engine/field-table.json`).

### Terms

For personal use on hardware you physically own. XY Colour does not condone piracy: use only files
from a device you own. Provided as is, without warranty of any kind (see LICENSE): changing your
device's files may affect how it works.

## Themes

A theme is four knob colour families (five stops, dark to light; the middle stop is the knob's
own colour), an optional screen ramp (background, optional middle, text), colours for the XY's
moving parts, and changes to single parts of single screens. Save one as a file, or all of yours
as a pack: your themes, the knobs you set on parts, and the look (the theme on every screen and
each screen's own). Open either by the button or by dropping it on the page; a pack's look comes
with an Undo.

Text stays readable: where a theme would put a text on a colour too close to its own (a title on
a header cell, say), the text takes the theme colour that reads best there. The two Field presets
are drawn exactly as the Field's own mapping draws them.

Which knob owns a part:

| Screens | How it is known |
| --- | --- |
| XY | Header cells, parts named after knobs, a per-screen table and the grey pairing (greys 1-2 knob 1 ... 7-8 knob 4) |
| open-xy machines | Measured: the machine's screen code runs with each knob at its ends while notes play and stop; a part takes the knob behind most of its movement |
| OP-1 Field engines | The Field draws each knob in its colour family, by the Field's colour names: blues knob 1, browns knob 2, reds knob 4; greys and teals stay neutral |

When a guess is wrong, click the part and set its knob. These apply in every theme and travel in
packs.

Machines that also run on the OP-1 Field are offered a **Meadow version**: colours read from that
version's catalog picture, which the page downloads from its public repository.

### Layout: a change every theme shares

On a screen, **Rotate groups**, a group's own arrow and switching two letters move the theme's own
colour sets about. That is the pack's layout, not a colour: every theme takes it, each in its own
colours. The same button beside the groups turns the whole theme, on top of what a screen already has.
A colour you pick stays in the theme you picked it in. Under the groups, **Every theme** and **Only**
this one say who a screen's layout and its colours are for, and either can be changed; a colour given
to every theme is worked out for each as the difference from the colour it replaced.

A pack saved before this opens looking the same, its screens' own layouts only in the theme they were
made in. **Share its layout with every theme**, in that theme's ⋯ menu, gives them to all the others
and shows the screens side by side. Backgrounds and single replaced colours stay where they are.

## Limits

- Parts that share one paint (a machine's palette entry) take one colour.
- Colours a machine's code sets while it runs can't be changed.
- On a light screen, screens the XY fills black itself stay black.
- See-through parts (fill-opacity and stroke-opacity, as open-xy's machines use) are not yet confirmed to draw on the XY's own screens.

## Build

The hosted page is built by `.github/workflows/site.yml` on every push and every six hours. Each
run copies open-xy's kit beside the page (open-xy.com doesn't let other sites
read them) and builds the previews the kit leaves out (effects, sample engines, note players)
from each machine's source at the commit open-xy's catalog pins, with open-xy's own SDK:

```sh
CXX=clang++ uv run --no-project --with numpy==2.3.5 python tools/build-previews.py <open-xy> <work folder> public/extra-previews.json <kit.json>
```

```sh
npm install
npm run dev     # http://localhost:5179, or the next free port (can download the kit itself)
npm run build   # dist/xy-colour.html, one offline file
```

Every output is checked before it can be saved or sent: the same elements and ids in the same
order, only colours (and, by your change, line width and see-through) different, no numbers the
XY's parser refuses.

## Credits

USB transfer and the machine screen runtime are open-xy's (MIT, `vendor/open-xy`, see
`vendor/open-xy/MANIFEST.json`). Not affiliated with teenage engineering.
