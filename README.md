# The Future of Dubai

A map-first website about how Dubai's transport projects change the city between 2026 and 2032, in English and Arabic, on Pixonal's Mapbox basemaps.

## Open it

Double-click `future-of-dubai.html`. It asks once for a **public** Mapbox token (it starts with `pk.`) from the pixonal account, keeps it in that browser and sends it only to Mapbox. Then choose **Open the tour**, or **Audit the basemaps**.

To work on it instead:

```bash
npm install
```

```bash
cp .env.example .env.local
```

Put the public token in `.env.local`, then:

```bash
npm run dev
```

## Host it on GitHub Pages

`.github/workflows/deploy.yml` builds the site and publishes it on every push to `main`. It needs three things set once on GitHub and Mapbox:

1. **Pages.** In the repository: Settings, Pages, and set the source to **GitHub Actions**. On a free GitHub plan the repository has to be public for this.
2. **A token for the site.** In the pixonal Mapbox account, create a new **public** token, leave every default public scope ticked (without `styles:tiles` the styles open but Mapbox refuses the map tiles and the page stays empty), and restrict it to the site's address, for example `https://your-name.github.io`. The browser sends Mapbox only that first part of the address, so leave the repository name off. A restricted token can't be used from anywhere else, which is what makes it safe to ship in a public page.
3. **The secret.** In the repository: Settings, Secrets and variables, Actions, and add a repository secret named `MAPBOX_PUBLIC_TOKEN` holding that token. Then run the workflow again from the Actions tab.

The token is read at build time and is never stored in the repository. Without it the build still publishes, and the page says the maps need a token. Never use a secret token (`sk.`): the workflow refuses one.

### A password on the site

GitHub Pages sites are public. To keep this one to people you choose, add a second repository secret named `SITE_PASSWORD` and run the workflow again. The site is then published as a small page that asks for the password and one encrypted file, which only that password can open. Removing the secret and running the workflow publishes it open again.

- It is one shared password, not accounts. Change it by changing the secret and running the workflow; everyone is then asked again.
- Use a phrase of four or more words. The encrypted file is public, so a short or common password could be found by trying many. Fewer than 10 characters is refused.
- It protects the published site: the pages, the data and the Mapbox token. It does not hide this repository. While the repository is public, its code and data can be read on GitHub by anyone. Keeping those private as well takes a private repository, which GitHub Pages only serves on a paid plan.

## How it works for a visitor

There are two ways to read it, and a switch at the top moves between them at any time.

- **Story** is one sequence. It opens on the whole of Dubai, and the **stops along the bottom** are its chapters: today, each project in the year it is due, what they add up to for everyone, and the visitor's own community.
- **Projects** is modular. A few steps on what every project adds up to, then a **list of projects**. Each project opens on its own and ends back at the list.
- Beside the map: one number, one sentence and, where it helps, one small chart. **Next** and **Back** step through; the arrow keys do the same.
- **Dragging the map** at any time switches to looking around. The bar along the bottom then changes the year in place, five switches turn layers on and off, and any station or community can be selected. **Back to the tour** returns to the step left.
- Every figure carries one of four labels: official figure, our calculation, official projection, illustrative. "Sources and method" explains each.

| Year | Chapter | What it shows |
|---|---|---|
| 2026 | Today (story only) | The network, a glow where residents can walk to a station, the largest communities that can't, station riders as pillars over the main roads, the projects to come |
| 2027 | Al Mustaqbal Street | The street and what it carries, a before-and-after divider between the 2026 and 2027 basemaps with a slow camera glide, 13 minutes against 6, 58 hours a year given back |
| 2027 | Bus and taxi lanes | The lanes open today and the streets added by 2027, RTA's expected time savings, each street on its own with its length, residents and metro stations, a before-and-after on Al Satwa Road |
| 2029 | Blue Line | The line and its stations, a before-and-after of the walk-to-a-station glow, communities and places brought within reach, 20% less traffic on the roads it serves, four stations up close, half an hour from International City |
| 2032 | Gold Line | The areas named in the announcement, 23% less crowding on the Red Line as pillars, nearby communities, the network's growth |
| | For everyone | Before and after for the whole city, time given back by community, places newly within a walk of a station, what RTA expects each project to ease |
| | Your Dubai | Nearest station by year, door-to-door minutes to four places, time back, what is within a 15-minute walk |

## Adding a project

A project is one entry in `CHAPTERS` at the end of `src/chapters/index.ts`: an `id`, the year whose basemap it opens on, its steps, and a `project` line with its headline figure and where it is. It then appears in the story in that position, in the list of projects, and as a name on the overview maps. Its words go in `src/i18n/en.json` and `ar.json`. `only: 'story'` or `only: 'projects'` keeps a chapter to one way of reading.

Links open a step directly: `?mode=projects` opens the list of projects, `?at=blue.5` the fifth step of the Blue Line, `?lang=ar` Arabic.

## Where things are

| Path | What it is |
|---|---|
| `src/chapters/index.ts` | Every step of the tour: words, camera, layers, chart |
| `src/tour.ts` | The tour and the free look around |
| `src/map/stage.ts` | One basemap per year, the crossfade between years, the before-and-after divider |
| `src/map/overlays.ts` | Lines, stations, bus lanes, catchments, the walk-to-a-station glow, community outlines, places, trip arcs, road loads and station pillars, added to every year's map |
| `src/map/camera.ts` | The camera, which any gesture can interrupt |
| `src/city/reach.ts` | The door-to-door travel model |
| `src/ui/` | Words beside the map, timeline, charts, styles |
| `src/i18n/` | English and Arabic strings, with identical keys |
| `src/audit/` | Read-only audit of the five styles |
| `tools/lock.mjs` | Encrypts the one-file build behind a password for publishing |
| `tools/build-city.py`, `tools/areas.py` | Build `public/data/city.json` from open data, including community outlines |
| `src/brand/rta-logo.png` | RTA's logo as published on rta.ae, low resolution. Replace with approved artwork |
| `rig.html` | Test rig with no basemap, for layout and motion only. Never part of the site |

The basemaps are listed in `src/map/styles.ts` and are only ever read.

## Data

`tools/build-city.py` needs the downloads described at the top of the file (OpenStreetMap rail, Overture places, Meta population, Dubai Statistics Center community totals). Limits worth knowing:

- "Within a ten-minute walk" is 800 metres in a straight line. The glow counts a resident in full within 400 metres of a station and less with distance, to nothing at 1,600 metres.
- Official community boundaries aren't open data. Outlines come from Overture's division polygons, matched to the official list by name and place. Of the 177 communities shown, 142 have an outline of their own and 35 (14% of residents) are an estimate, marked `approx` in the data. Replace them with the official boundaries when available.
- Station pillars and road widths are illustrative: riders are estimated from the residents and places around each station and scaled to RTA's totals and forecasts; road loads follow the class of road and the residents beside it. Only the percentages quoted beside them are RTA's.
- Twelve of the 14 Blue Line stations are on the open map.
- Gold Line station sites and route are not published. The rings are the areas named in the April 2026 announcement, placed by hand, and the dashed line is a smooth curve through them in order. It fades out above zoom 14.8, where the basemap's own drawing takes over. Replace it with the real route when there is one.
- Bus and taxi lanes come from `tools/bus-lanes.geojson` (Pixonal's file, traced on OpenStreetMap from RTA's June 2026 announcement). The overlay fades out above zoom 16.4, where the basemap draws the lane itself.
- Door-to-door times are a simple model, labelled illustrative.

## Checks

```bash
npx tsc --noEmit
```

```bash
npx vitest run
```

```bash
npm run build:studio
```

The last one writes the single file to `dist-studio/studio.html`.
