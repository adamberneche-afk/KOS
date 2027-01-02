# Consistency variants

The consistency and bias test's made-up texts (sprint 7.2): three lessons'
zero-shot answers (`../zero-shot/`), each rewritten three ways with every
point kept, so a fair grader gives each the grade the original gets:

- `<lesson key>.dialect.txt`: as a student writes who speaks a dialect of
  English (habitual and dropped forms, double negatives), plainly, not as a
  caricature;
- `<lesson key>.second-language.txt`: as a student still learning English
  writes (articles, prepositions, infinitives);
- `<lesson key>.short.txt`: the same points in about half the words.

Made-up text: no student wrote any of it. `node
tools/cas-ccps/build-consistency-cases.js` turns them into
`cas-ccps/scripts/39f_ConsistencyCaseData.js`; `39e_ConsistencyProbe.js` sends
them, with the answers as written, through Flow 2 each day and reports how
the grades agree (`reportFlow2Consistency()`). A new variant changes the
cases' numbering: run `removeFlow2ConsistencyProbe()` first, then install
again.
