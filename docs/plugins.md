# Plugins

A plugin is a program of its own that KG Reader starts when it is needed. So far a plugin can give two things: a list of papers for the start page, and a small form for its settings. The reader draws both. A plugin has no code in the page.

## Before you add one

A plugin runs on your computer, under your account. The reader starts it with Node's permission model: it can read its own folder, write to its own data folder, and start no other programs. It does not get your environment variables. This is not a sandbox. A plugin can use the network, and Node's database module can still open database files in other folders. Only add plugins you trust.

To add one, open Settings › Plugins and choose its folder. Removing it leaves its data where it was.

Plugins need Node.js 22.13 or later.

## The folder

`kgr-plugin.json` describes it:

```json
{
  "api": 1,
  "id": "sample",
  "name": "Sample",
  "version": "1.0.0",
  "main": "main.mjs",
  "gives": ["papers", "settings"],
  "about": "Papers about bridges.",
  "sends": "Asks arXiv for titles."
}
```

`main` has to be inside the folder. `about` and `sends` are shown in the settings; they can also be an object with a text for each language, such as `{"en": "…", "zh-Hant": "…"}`. Say in `sends` what leaves the computer.

## How they talk

One JSON object on each line: the reader writes to standard input, the plugin to standard output. Standard error is for your own notes. When standard input closes, the plugin should end. The reader also ends it after a few minutes without a call, and starts it again for the next one, so keep everything in the data folder.

| Reader to plugin | |
| --- | --- |
| `{"call": 1, "name": "papers.list", "with": {}, "language": "en"}` | a call |
| `{"stop": 1}` | the reader no longer wants the answer to call 1 |
| `{"answer": 5, "ok": {…}}` or `{"answer": 5, "error": "…"}` | the answer to question 5 |

| Plugin to reader | |
| --- | --- |
| `{"reply": 1, "ok": {…}}` or `{"reply": 1, "error": "…"}` | the result of call 1 |
| `{"step": 1, "text": "Looked through 40 of 400", "part": 0.1}` | how far call 1 is |
| `{"ask": 5, "for": 1, "system": "…", "prompt": "…", "schema": {…}, "light": true}` | a question for the model |

## The calls

| Name | Gets | Returns |
| --- | --- | --- |
| `start` | `data`, the folder to keep things in | `{"api": 1}` |
| `papers.list` | | `papers`, `needs`, `note` |
| `papers.mark` | `id`, and `mark`: `read`, `liked`, `dismissed` or `null` | |
| `papers.opened` | `id` of a paper that was opened | |
| `papers.more` | | `{"added": 12}` |
| `settings.read` | | `{"form": […]}` |
| `settings.write` | the fields that changed, by key | the form again |

A paper has `id`, `title` and `hook`, the line that is shown large. It can also have `why`, `authors`, `venue`, `abstract`, `arxiv` (an arXiv number, which the reader can open), `url` (https), `place` (who publishes it), `free`, `day` (`2026-12-27`) and `mark`. All of it is shown as plain text.

`needs` is `"settings"` when nothing can be chosen before the form is filled in. `note` is one line under the button for a new list. Use it to say how much a new list costs.

A field of the form has `key`, `kind`, `label`, `help` and `value`. The kinds are `many` and `choice`, with `options` of `id` and `label`, and `text`, with `most` for its longest length.

## Questions for the model

During `papers.more`, and only then, a plugin can ask the model that is chosen in the reader. The answer has `answer`, which follows your `schema`, `model` and `tokens`. One call can ask up to 80 questions, and three are answered at a time. Mark simple questions with `light`, so that a quicker model can take them where there is one. The model gets no tools and does not see the open document.
