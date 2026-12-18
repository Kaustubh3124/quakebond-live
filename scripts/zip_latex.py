# Packs the LaTeX manuscript (paper.tex, references.bib, tables/, figures/) into a zip for Overleaf.
# Run from the latex/ directory (npm run latex does this).
import os, zipfile
with zipfile.ZipFile('quakebond-paper-latex.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in ['paper.tex', 'references.bib']:
        z.write(f)
    for d in ['tables', 'figures']:
        for name in sorted(os.listdir(d)):
            z.write(os.path.join(d, name))
print('wrote latex/quakebond-paper-latex.zip')
