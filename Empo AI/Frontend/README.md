# Empo frontend

This folder holds the original frontend design plus the runnable standalone
app built from it.

| Path | What it is |
| --- | --- |
| `index.html` | Desktop design reference. |
| `app.html` | Phone / mobile shell design reference. |
| `image.png`, `image-1.png` | Reference screenshots supplied with the design. |
| `Empo-_-AI-pet-logo.html` | Original bundled logo page. |
| `app/` | The independent Empo app. **Start here.** |

## Run the app

```fish
cd app
./scripts/install.sh
empo-app
```

`app/README.md` covers the launcher, features, integration seam, tests, and
the **Glass / Material** appearance switch. Glass is the default; Material is
the original warm opaque design.

The design files are kept as references and are not loaded by the app.
