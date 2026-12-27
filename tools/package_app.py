"""Package only runtime code, question data and referenced images (no PDFs)."""
import argparse
import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = ['index.html', 'style.css', 'question-bank.js', 'filters.js', 'study-core.js', 'app.js', 'pwa.js',
         'offline-data.js', 'version.json', 'sw.js', 'floating-answers.js', 'manifest.webmanifest', 'icons/icon-192.png',
         'icons/icon-512.png', '.nojekyll', 'vendor/firebase.js', 'cloud-config.js',
         'sync-core.js', 'cloud-sync.js', 'theory.html', 'theory.css', 'theory.js', 'theory-index.js', 'kmle-links.js', 'ui.js', 'preferences.js', 'image-sizes.js', 'assets/fonts/PretendardVariable.woff2', 'assets/fonts/OFL.txt', 'icons/library.svg',
         'discussion.js', 'activity.js', 'discussion.css', 'talk-media.js', 'ink-store.js', 'handwriting.js', 'handwriting.css', 'study-tools.js', 'vendor/katex.min.js', 'vendor/mhchem.min.js', 'vendor/katex.min.css', 'vendor/katex-LICENSE.txt', 'content-core.js', 'figure-editor.js', 'concept-notebook.js', 'reading-data.js', 'reading-cards.js', 'content-client.js', 'report-ui.js', 'content.css', 'admin.html', 'admin.js', 'subject-groups.js']


FILES.extend(['study-assets.js','sync-pages.js','usage.js','formula-data.js','formula.js'])
FILES.extend(['tutor-api.js','tutor-images.js','tutor.js'])
FILES.extend(['reviewed-bank.js', 'proofreading.js'])
FILES.extend(['bank-editor.html', 'bank-editor.css', 'bank-form.js', 'bank-audit.js', 'bank-editor.js', 'bank-anchors.js'])
FILES.extend(['exam-editor.html','exam-editor.css','exam-editor.js','exam-autosave.js','exam-cloud.js'])

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--zip', type=Path)
    parser.add_argument('--dist', type=Path)
    parser.add_argument('--theory-library', type=Path, help='Include theory files under kmle/ in the ZIP only')
    args = parser.parse_args()
    if not args.zip and not args.dist:
        parser.error('Choose --zip or --dist')
    offline = json.loads((ROOT / 'offline-data.js').read_text(encoding='utf-8').removeprefix('globalThis.DAPCHIGI_OFFLINE = ').rstrip(';\n'))
    paths = FILES + sorted(offline['assets'])
    assert all(not path.lower().endswith('.pdf') for path in paths)
    web = [path for path in paths if not path.startswith('assets/img/')]
    runtime_size = sum((ROOT/path).stat().st_size for path in web)
    assert runtime_size < 1_000_000_000, f'Runtime exceeds GitHub Pages size budget: {runtime_size} bytes'
    print(f'Runtime size: {runtime_size / 1e6:.1f} MB', flush=True)
    if args.dist:
        args.dist.mkdir(parents=True, exist_ok=True)
        for path in web:
            target = args.dist / path
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / path, target)
        assert not list(args.dist.rglob('*.pdf')), 'Distribution directory contains a PDF'
        print(f'Static site: {args.dist.resolve()} ({len(web)} files, no PDFs)')
    if args.zip:
        args.zip.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(args.zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            for path in paths:
                archive.write(ROOT / path, path)
            if args.theory_library:
                library = args.theory_library.resolve()
                index = json.loads((library/'library.json').read_text(encoding='utf8'))
                for name in sorted(index['assets']):
                    source = (library/name).resolve()
                    assert source.is_relative_to(library) and source.suffix.lower() != '.pdf'
                    archive.write(source, 'kmle/'+name)
            archive.writestr('START.txt', 'SCH library\n\nMobile: https://shinmg33.github.io/dapchigi/\nInstall from the browser, then download subjects in the app.\nDesktop: extract all files, then open index.html. Theory files are in kmle/.\nOriginal PDFs and KMLE exam questions are not included.\n')
        with zipfile.ZipFile(args.zip) as archive:
            assert not any(name.lower().endswith('.pdf') for name in archive.namelist())
        print(f'ZIP: {args.zip.resolve()} ({args.zip.stat().st_size / 1e6:.1f} MB, no PDFs)')


if __name__ == '__main__':
    main()
