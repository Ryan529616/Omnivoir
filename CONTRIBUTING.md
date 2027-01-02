# Contributing

Bug reports and ideas are welcome as [issues](../../issues/new/choose), in English or 中文. Use a document you can share publicly. Report security problems [privately](SECURITY.md).

For anything larger than a small fix, please open an issue first so we can agree on the approach.

## Where things are

| Folder | What is in it |
| --- | --- |
| `web/` | The reader's pages, in plain JavaScript and CSS. `web/samples/` has the sample papers. |
| `server/` | The local service, in Node.js. `server.mjs` starts it. |
| `app/` | The Windows app and its installer, in C# |
| `mac/` | The Mac app and disk image, in Swift and shell |
| `locales/` | The English interface text, in `en.json`. The text in the code is Traditional Chinese. |
| `docs/` | The website and the pictures in the guides |
| `tools/` | Packaging, the translation check and the reader test |

## Run it

You need Node.js 22.13 or newer.

```sh
npm ci --ignore-scripts
npm start
```

If you also use Omnivoir, set `KGR_DATA_DIR` to an empty folder first. That keeps your own records out of it.

## Test it

The test opens both sample papers with a temporary profile. It needs no AI account.

```sh
npm install --prefix tools --no-save --no-package-lock --ignore-scripts playwright-core@1.66.1
node tools/node_modules/playwright-core/cli.js install chromium
node tools/reader-smoke.mjs chromium
```

[GitHub Actions](.github/workflows/reader.yml) runs the same test on Windows, macOS and Linux for every pull request. To build the apps, see [Run it from source](GUIDE.md#run-it-from-source).
