// Text for the bundled samples. "~" marks a permitted hyphenation point.
// The documents say they are synthetic: no real authors, venues or results.

export const paper = {
  title: ['Recovering Reading Order in Multi-Column', 'Documents by Projection Clustering'],
  authors: 'ColumnSnap Project',
  affiliation: 'Synthetic sample document for layout testing',
  abstract:
    'Abstract. Text copied from a two-column page often arrives scrambled, because the file stores glyph positions and drawing order rather than reading order. We describe a small deterministic method that recovers the intended sequence from geometry alone. The method projects body text onto the horizontal axis, finds the gutter as a low-occupancy valley, separates full-width blocks from column text, and reads each column from top to bottom. It needs no training data and reports the blocks it is unsure about.',
  body: [
    ['h1', '1 Introduction'],
    ['p', 'Portable documents describe how a page looks, not how it reads. A viewer receives a list of posi~tioned text runs and paints them in the order they were written. When the pro~ducing program writes one line from the left column and then the line beside it from the right column, a copied passage alter~nates between two unrelated sentences.'],
    ['p', 'Readers notice the damage at once, but soft~ware does not. Search indexes, screen readers and note-taking tools all con~sume the same broken stream. The usual remedy is to repair each para~graph by hand, which is slow and easy to get wrong when the topic is tech~nical.'],
    ['p', 'This sample shows a page where every pair of neigh~bouring lines is stored in the wrong order. It exists so that the recon~struction can be checked by eye against a known layout.'],
    ['h1', '2 Problem Setting'],
    ['p', 'We treat a page as a set of text runs, each with a baseline, a hori~zontal extent and a font size. The goal is a permu~tation of those runs that matches the order a person would read them in, together with para~graph boundaries.'],
    ['p', 'Two-column pages are rarely uniform. Titles, abstracts and wide tables cross the gutter, and foot~notes sit below the main flow in smaller type. A useful method has to recog~nise these regions before it assigns any line to a column.'],
    ['h2', '2.1 Why a midpoint split fails'],
    ['p', 'The simplest approach cuts the page at half its width. This works only when the gutter happens to be centred and nothing crosses it. A title that spans both columns is sliced into two frag~ments, and an asym~metric layout loses part of every line in the wider column.'],
    ['p', 'The failure is quiet. The output still contains every word, so a length check passes, yet the sentences no longer make sense.'],
    ['h1', '3 Method'],
    ['h2', '3.1 Finding the gutter'],
    ['p', 'Body text is projected onto one hundred bins across the page width. Bins inside a column are covered by nearly every line, while bins inside the gutter are covered only by full-width blocks. We search the middle of the page for the deepest valley and then refine its edges from the measured line ends.'],
    ['p', 'A valley alone is not suffi~cient evidence. A narrow table can also leave an empty strip, so we require several lines on both sides whose widths fill most of their column. Pages that do not meet this test are read as a single column.'],
    ['h2', '3.2 Separating spanning blocks'],
    ['p', 'Any line that crosses the gutter with contin~uous text is treated as a spanning line. Spanning lines divide the page into hori~zontal bands. Inside a band the left column is read first and the right column second, and the bands them~selves are read from top to bottom.'],
    ['p', 'This ordering matches the conven~tion used by most journals. It also keeps a wide table in place between the text that precedes it and the text that follows.'],
    ['h2', '3.3 Joining paragraphs'],
    ['p', 'Wrapped lines are merged when their spacing and inden~tation agree with the surrounding text. A trailing hyphen is removed when the next line begins with a lower-case letter, unless the first part is a common compound prefix, as in two-column or self-contained.'],
    ['p', 'Paragraphs may continue across the gutter or across a page break. The final fragment of one column is there~fore joined to the opening of the next when it does not end a sentence.'],
    ['h1', '4 Reporting Uncertainty'],
    ['p', 'Geometry cannot settle every case. Tables, captions, foot~notes and full-width banners are marked for review together with the rule that selected them. The reader can exclude a block, or move it, before copying the result.'],
    ['p', 'Pages that contain only an image are reported as scanned. No text is invented for them, because recog~nising characters in a picture is a different problem.'],
    ['h1', '5 Worked Example'],
    ['p', 'Consider the first page of this sample. The title, the author line and the abstract cross the centre of the page, so they form one full-width band. The introduction begins below them, and from that point every row holds one line from each column.'],
    ['p', 'The histogram of the lower region has two broad plateaus and one narrow valley between them. The valley sits near the centre because the columns are equal. Its measured edges come from the right-hand ends of the left lines and the left-hand starts of the right lines, not from the bins, so the bound~ary is accurate to a fraction of a point.'],
    ['h2', '5.1 Counting the damage'],
    ['p', 'The stored order can be compared with the recov~ered order. Each time two consec~utive lines in the file sit on opposite sides of the gutter, a reader who copies the page is thrown across it. We count these jumps and subtract the single jump that a correct reading of each band requires.'],
    ['p', 'The count is zero for files whose writer already stored one column after the other. That is common, and it is reported as such. In those files the remaining benefit is the removal of line breaks and hyphens, not a change of order.'],
    ['h2', '5.2 Checking by eye'],
    ['p', 'The overlay draws both sequences on top of the page. The red path shows the stored order and the green path shows the recov~ered one. An incorrect decision is visible as a green block that starts in the wrong place, and it can be moved or excluded.'],
    ['h1', '6 Limitations'],
    ['p', 'The method assumes hori~zontal text and at most two columns. Nested tables, margin notes and text that wraps around an irreg~ular figure may be placed incorrectly. Displayed equations are recovered as plain characters and lose their structure.'],
    ['p', 'Documents whose fonts lack a character map cannot be repaired by reor~dering, since the under~lying codes do not correspond to readable text.'],
    ['h1', '7 Conclusion'],
    ['p', 'Reading order can be recovered for a large class of two-column pages with a short sequence of geometric steps. Each step can be inspected, and each uncertain decision is visible to the person who relies on the output.'],
  ],
  footnotes: [
    ['1 This document is synthetic. It was generated by the', 'ColumnSnap sample script and reports no experiments.'],
    ['2 Column widths are equal here. The second sample', 'uses an uneven split of 38 to 62 percent.'],
  ],
  footnotes2: [['3 Hyphenation points in this sample were placed by hand.'], ['4 Both pages store left and right lines alternately.']],
};

export const report = {
  title: 'Cooling Loop Inspection: Technical Brief',
  subtitle: 'Synthetic sample report. All readings are illustrative and describe no real installation.',
  left: [
    ['h1', 'Summary'],
    ['p', 'Four pump stations were reviewed for flow rate, bearing temperature and motor vibration. Three operate within their design range. Station C runs warm and should be serviced first.'],
    ['p', 'This narrow column holds the summary, while the wide column carries the supporting detail. A cut at the page midpoint would land inside the wide column.'],
  ],
  right: [
    ['h1', 'Inspection Notes'],
    ['p', 'Each station was observed for a full operating cycle. Flow was read at the outlet, and temper~ature was taken at the bearing housing after the loop had reached a steady state. Vibration was logged at the motor mount.'],
    ['p', 'Station C showed a slow rise in bearing tempera~ture that did not level off. The pattern is consis~tent with a partly blocked strainer, which reduces flow and makes the pump work harder for the same output.'],
  ],
  tableCaption: 'Table 1: Readings by station',
  table: [
    ['Station', 'Flow (L/min)', 'Bearing (C)', 'Vibration (mm/s)', 'Status'],
    ['A', '412', '48', '1.2', 'Normal'],
    ['B', '405', '51', '1.4', 'Normal'],
    ['C', '338', '74', '3.9', 'Service'],
    ['D', '418', '47', '1.1', 'Normal'],
  ],
  left2: [
    ['h1', 'Next Steps'],
    ['p', 'Clean the strainer at Station C and repeat the reading after one day of normal operation.'],
    ['p', 'If the temper~ature stays high, replace the bearing. Keep the other stations on their usual schedule.'],
  ],
  right2: [
    ['p', 'The chart compares bearing tempera~ture across the four stations. Stations A, B and D sit close together, which suggests that the shared supply line is not the cause of the rise at Station C.'],
  ],
  figureCaption: 'Figure 1: Bearing temperature by station.',
  right3: [
    ['p', 'A second visit is recom~mended once the strainer has been cleaned. The same instru~ments should be used so that the two sets of readings can be compared directly.'],
  ],
  footnote: '1 Readings are invented for this sample and rounded to whole units where practical.',
};
