#!/usr/bin/env bash
# Compiles latex/paper.tex and latex/supplement.tex, copies the PDFs to the main folder and packs the LaTeX sources.
# Run after scripts/figures.mjs and scripts/build_docs.mjs, or all three with: npm run docs
set -euo pipefail
cd "$(dirname "$0")/../latex"
for d in paper supplement; do
  latexmk -pdf -interaction=nonstopmode -halt-on-error "$d.tex" > "$d.build.log" 2>&1 || { tail -40 "$d.build.log"; exit 1; }
  if grep -qE "Reference .* undefined|Citation .* undefined" "$d.log"; then echo "$d: undefined references"; exit 1; fi
  if grep -q "^Overfull" "$d.log"; then echo "$d: something is wider than the page"; grep "^Overfull" "$d.log"; exit 1; fi
  cp "$d.pdf" "../$d.pdf"
done
rm -f quakebond-paper-latex.zip
zip -q -X -r quakebond-paper-latex.zip paper.tex supplement.tex paper.bbl supplement.bbl references.bib figures
echo "wrote paper.pdf, supplement.pdf and latex/quakebond-paper-latex.zip"
