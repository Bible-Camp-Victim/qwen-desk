# Design sets

A design set = **look** (palette + material) + **accent** + **icon style** + **app icon** + chat font, plus tint, corner
roundness and line weight. Choose one in Settings → Appearance, then change any field; your changes are kept per set and
"Reset to original" undoes them.

| Set | Look | Accent | Icons | App icon |
|---|---|---|---|---|
| Claude | Claude (opaque) | clay | Lucide | Paper |
| Clay Glass (default) | Clay Glass | clay | Phosphor | Clay Glass |
| Graphite | Graphite glass | system blue | Solar line | Graphite |
| Noir | Noir (Droppy-style black) | indigo | Phosphor bold | Noir |
| Mist | Mist (aurora) | violet | Solar duotone | Aurora |
| Studio | Graphite, dark | orange | Tabler | Studio |
| Midnight | Noir | blue | Carbon | Midnight |
| Blossom | Mist, light | pink | Phosphor duotone | Blossom |
| Grove | Clay Glass | green | Phosphor | Grove |
| Tide | Graphite | teal | Solar bold | Tide |
| Ink | Claude, light | graphite | Lucide (hairline) | Ink |
| Sunset | Clay Glass | orange | Phosphor fill | Sunset |

- Looks are CSS custom-property sets in `web/src/theme.css` (`[data-look]` × `[data-theme]`); accents use `[data-accent]`.
- Glass = translucent fill + `backdrop-filter` blur + a light rim (`.glass`). In the app the window behind the page is real
  macOS vibrancy; in a browser an ambient gradient stands in.
- Icons: `scripts/build-icons.mjs` extracts the ~80 icons the UI uses from 12 Iconify styles into `web/public/icons/*.json`
  (loaded on demand; Lucide ships in the bundle). Use `<I n="search" />` in components.
- App icons: `scripts/build-appicons.mjs` draws 12 variants from the traced Qwen mark into `web/public/appicons/`.
