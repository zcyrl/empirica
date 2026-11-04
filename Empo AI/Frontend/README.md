# Empo frontend

This folder holds the original frontend design plus the runnable standalone
app built from it.

| Path | What it is |
| --- | --- |
| `index.html` | Desktop design reference. |
| `app.html` | Phone / mobile shell design reference. |
| `image.png`, `image-1.png` | Reference screenshots supplied with the design. |
| `Empo-_-AI-pet-logo.html` | Legacy bundled logo page; not used by the app. |
| `app/` | The independent Empo app. **Start here.** |

## Run the app

```fish
cd app
./scripts/install.sh
empo-app
```

`app/README.md` covers the launcher, local AI bridge, features, tests, and the
**Glass / Material** surface switch. A sun/moon button in the top bar switches
light and dark mode for both surfaces. Glass is the default; Material is the
original warm opaque design.

The design files are kept as references and are not loaded by the app.
