# XChain Wallet themes

A theme is a JSON file that gives XChain Wallet a named color palette. It has an ID, a display name, a version, an author, a license, and separate token maps for light and dark mode.

Token keys are the complete CSS custom property names used by the wallet, including the `--xc-` prefix. Token values are literal colors. Use a supported hex, `rgb()`, `rgba()`, `hsl()`, or `hsla()` color. References such as `var()`, images, URLs, and other CSS are not accepted.

Both `modes.light.tokens` and `modes.dark.tokens` are required. Each mode must include the required palette tokens and must keep text and its surfaces at WCAG AA contrast. The validator reports missing or unknown tokens, unsafe values, and contrast failures.

The standard files in this directory are useful starting points. `xchain.json` records the wallet's built-in light and dark colors, so selecting it does not change the wallet's appearance.

## Check a theme

From the repository root, run:

```sh
node tools/themes/validate.mjs path/to/theme.json
```

To check every theme in this directory, run:

```sh
node tools/themes/validate.mjs themes/
```

## Submit a theme

1. Copy one of the standard JSON files and give it a unique lowercase ID and filename.
2. Replace the metadata and colors. Include both light and dark modes.
3. Run the validator and fix every reported problem.
4. Open a pull request that adds the JSON file under `themes/` and use the theme pull request template.

The pull request should explain the palette, identify its license, and include light and dark screenshots. Do not include fonts, scripts, remote assets, or personal data in a theme file.
