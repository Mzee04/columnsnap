# ColumnSnap

**[Open the app](https://columnsnap.vercel.app/)**

![ColumnSnap showing the stored order in red and the recovered order in green](docs/screenshot.jpg)

Copy text from a two-column PDF and you often get this:

> Portable documents describe how a page looks, not how it Body text is projected onto one hundred bins across the reads. A viewer receives a list of positioned text runs and page width.

ColumnSnap puts the text back in reading order, repairs hyphenated line breaks, and gives you clean Markdown. It runs entirely in the browser: no server, no account, no API key, no upload.

Open the app and a sample paper is already loaded. Red shows the order stored in the file, green shows the order ColumnSnap recovered.

## Why this happens

A PDF stores positioned pieces of text in drawing order, and nothing requires that order to match reading order. If the program that made the file wrote across both columns line by line, a copy does the same.

## Why not just cut the page in half

**v1 is that simple baseline: it cuts the page at 50%.** It works on a symmetric page with nothing crossing the middle. It fails on everything else: titles and abstracts are sliced in two, wide tables lose half their columns, and on a 38/62 layout every line of the wide column is cut.

**v2 looks for the gutter.**

1. Project body-sized text onto 100 bins across the page and find the low-occupancy valleys between 30% and 70% of the width.
2. Accept a valley only if both sides hold several lines that fill most of their column, overlap vertically, and share a left edge. A valley alone can also come from a table.
3. Take the gutter's edges from the measured line ends, not from the bins.
4. Pull out lines and tables that cross the gutter. They divide the page into bands.
5. In each band, read the left column, then the right. Footnotes go last.
6. Join lines into paragraphs, including across the gutter and across pages.

Both engines ship. Switch to **v1 Naive 50/50 Split** on the *Report + Table* sample to see the difference.

## When it is unsure

These blocks are flagged in amber with the rule that caught them. Click one to read the reason, or to leave it out.

| Flag | Rule |
| --- | --- |
| Table | Two or more consecutive lines with several aligned gaps, or rows next to a `Table` caption |
| Equation | A line with a mathematical sign and hardly any words, set in or numbered |
| Footnote | Smaller than body text, in the bottom 15% of the page |
| Caption | Starts with `Figure`, `Fig.` or `Table` and a number |
| Spanning block | Crosses the gutter on a two-column page |
| Mostly numbers | At least 40% numbers: cells of a table that could not be aligned |
| Figure text | Labels and axis ticks above a `Figure` caption. Left out unless you include it |
| Page number, running header or footer, rotated margin text | Left out unless you include it |

The **Block Inspector** lets you reorder blocks, correct their text and fix table cells, with undo and redo. Edits to your own PDFs are saved in this browser, so they come back when you open the same file again. Only the edits are stored, under a hash of the file, never the PDF or its name. **Clear all edits** removes them. You can open several PDFs at once and export them together as a `.zip` of Markdown files.

Confidence scores are fixed per rule, except that column text scores lower when the gutter is less clear. They rank what to check first and are not measured accuracy.

## Limits

- **No OCR.** A scanned page has no text to reorder. ColumnSnap says so and returns nothing.
- **Three or more columns** are read one after another, with a warning to check the order. A heading over only some of the columns is treated as full width.
- **Unclear columns.** Where the columns cannot be told apart, ColumnSnap keeps the order stored in the file and shows a warning.
- **Right-to-left pages** (Hebrew, Arabic) are read from the right column. This was checked on PDFs printed from Chrome, not on a wide range of documents.
- **Tables are a best effort.** Each printed line becomes a row, so a cell that wraps takes several rows until you merge them. Very tight columns can share a cell.
- **Equations** are flagged but come out as plain characters, without fractions or superscripts. The parts of a fraction can be out of order.
- **Many PDFs already store their columns in order**, TeX output in particular. For those, *Gutter Jumps Fixed* is zero or close to it, and the gain is joined paragraphs and repaired hyphens.
- **Hyphens are judged by rule.** The rest of the document is checked first, then a short list of common compounds. An unusual compound broken at its hyphen can lose it.
- The raw text is PDF.js text in file order. Some PDF viewers apply their own ordering, so what they copy can differ.

## Tested on

### Generated pages with a known answer

`npm run benchmark` builds 280 PDF pages with random column widths, gutters, type sizes and drawing order, reads them with PDF.js, and counts how many neighbouring lines are still neighbours in the output.

| | Stored order | v1 50/50 | v2 |
| --- | --- | --- | --- |
| Two equal columns | 34.3% | 100.0% | 100.0% |
| Unequal columns | 35.2% | 32.2% | 100.0% |
| Full-width title and abstract | 39.2% | 84.8% | 100.0% |
| Table across both columns | 35.3% | 78.3% | 100.0% |
| Footnotes and a figure caption | 44.2% | 85.9% | 100.0% |
| Three columns | 33.2% | 35.4% | 100.0% |
| One column | 68.1% | 100.0% | 100.0% |
| **All pages** | **38.7%** | **68.4%** | **100.0%** |

Over six seeds (1,680 pages), v2 got every line of 1,679 pages in order. These pages are synthetic and cleaner than real ones, so read this as a comparison between methods, not as accuracy on your PDFs. It checks reading order only, not table cells or hyphens. CI runs it on every push.

### Real papers

Two real papers, checked block by block against the expected reading order: [ResNet](https://arxiv.org/abs/1512.03385) (12 pages, CVPR style) and [SegNet](https://arxiv.org/abs/1511.00561) (14 pages, IEEE style). The gutter is found on all 26 pages, the body text comes out in order, and so do the numbered references: 50 of 50 and 70 of 70. Wide tables such as ResNet Table 1 and SegNet Table 2 come out as one table, with some cells to check. Neither paper is bundled here, but you can repeat the check with your own copies:

```bash
npm run check-pdf -- resnet.pdf segnet.pdf
```

It prints the layout found on each page and whether the numbered references come out in sequence. Add `--markdown` to see the text.

## Run it

Needs Node 22.13 or later.

```bash
npm ci
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Engine tests, plus end-to-end checks on the bundled PDFs |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the build with the production security headers |
| `npm run benchmark` | Measure reading order on generated pages. `-- --seed 2` makes different ones |
| `npm run check-pdf -- file.pdf` | Run the engine on any PDF from the command line |
| `npm run generate-samples` | Rebuild the PDFs in `public/samples/` |

## Privacy

`vercel.json` sets a Content-Security-Policy that restricts connections to the site's own origin, so the browser itself blocks the page from sending a PDF to another server. The PDF.js worker, fonts and character maps are served from the same origin.

## Code

| Path | Contents |
| --- | --- |
| `src/lib/gutter.ts` | Histogram, valley search, gutter confirmation |
| `src/lib/layoutEngine.ts` | Regions, bands, paragraphs, flags, metrics, v1 |
| `src/lib/tables.ts` | Finding tables and reading them into a grid |
| `src/lib/fileOrder.ts` | Fallback to the stored order when columns are unclear |
| `src/lib/geometry.ts` | Grouping text runs into lines |
| `src/lib/text.ts` | Hyphen and ligature repair |
| `src/lib/compose.ts` | Blocks to Markdown or plain text |
| `src/lib/document.ts` | Whole-document analysis and the reader's corrections |
| `src/lib/savedEdits.ts` | Edits kept in the browser |
| `src/lib/pdfAdapter.ts` | PDF.js page to plain data |

The sample documents are synthetic and say so on the page. Built with React, Vite, Tailwind CSS, PDF.js and pdf-lib.

## License

[MIT](LICENSE). The bundled pdf.js and IBM Plex fonts keep their own licenses.
