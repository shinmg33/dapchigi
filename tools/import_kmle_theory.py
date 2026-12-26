"""Import only the authorized KMLE theory corpus; never read problems/solutions.

python tools/import_kmle_theory.py --dataset PATH --library ../dapchigi-kmle
The separate static library keeps each Pages deployment below its size budget.
"""
import argparse
import hashlib
import html
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ['circulation'] + [f'book-{i}' for i in range(53, 73) if i != 62]
VOID = {'img', 'br', 'hr'}
ALLOWED = {'p','div','span','strong','em','u','s','mark','sub','sup','br','hr','h2','h3','h4',
           'table','thead','tbody','tr','td','th','a','img','video','ul','ol','li','blockquote'}
BLOCKED = {'script','style','iframe','object','embed','form','input','button','svg','math','template'}


def plain(value):
    return re.sub(r'\s+', ' ', html.unescape(re.sub('<[^>]+>', ' ', value))).strip()


def safe_style(value):
    kept = []
    for part in value.split(';'):
        key, sep, val = part.partition(':'); key, val = key.strip().lower(), val.strip().lower()
        if not sep or any(x in val for x in ['url','expression','var(','@','\\']): continue
        if key in {'color','background-color','border-color'} and re.fullmatch(r'#[0-9a-f]{3,8}|rgba?\([\d., %]+\)', val):
            # Normal text inherits the reader theme; meaningful colored emphasis stays.
            if key == 'color' and val in ['#000','#000000','#fff','#ffffff','rgb(0, 0, 0)','rgb(255, 255, 255)']: continue
            kept.append(f'{key}:{val}')
        if key == 'text-align' and val in {'left','right','center','justify'}: kept.append(f'{key}:{val}')
        if key == 'text-decoration' and val in {'underline','line-through'}: kept.append(f'{key}:{val}')
    return ';'.join(kept)


class TheoryHTML(HTMLParser):
    def __init__(self, media, theory_ids):
        super().__init__(convert_charrefs=True)
        self.output = []; self.stack = []; self.blocked = 0
        self.media = media; self.theory_ids = theory_ids; self.links = set()

    def handle_starttag(self, tag, attributes):
        if self.blocked or tag in BLOCKED:
            if tag not in VOID and tag not in {'input','embed'}: self.stack.append((tag, None, True)); self.blocked += 1
            return
        if tag not in ALLOWED:
            self.stack.append((tag, None, False)); return
        a = dict(attributes); out_tag = tag; out = {}
        if tag == 'span' and a.get('data-content-type') == 'theory':
            key = self.theory_ids.get(str(a.get('data-content-id')))
            if key:
                out_tag = 'a'; out['href'] = '?id=' + key; out['class'] = 'theory-internal'; self.links.add(key)
        if tag == 'a':
            href = (a.get('href') or '').strip()
            if re.match(r'^https?://', href, re.I):
                out.update(href=href, target='_blank', rel='noopener noreferrer')
            elif href.startswith('#'): out['href'] = href
        if tag in {'img','video'}:
            source = self.media(a.get('src',''))
            out['src'] = '__KMLE_BASE__' + source
            if tag == 'img': out.update(alt=a.get('alt','이론 참고 그림'), loading='lazy')
            else: out.update(controls='', preload='none')
        if tag in {'td','th'}:
            for name in ['colspan','rowspan']:
                if re.fullmatch(r'[1-9]\d?', a.get(name,'')): out[name] = a[name]
        if tag == 'div':
            if re.fullmatch(r'[0-6]', a.get('data-indent','')): out['data-indent'] = a['data-indent']
            if a.get('data-align') in {'left','center','right'}: out['data-align'] = a['data-align']
        style = safe_style(a.get('style',''))
        if style: out['style'] = style
        self.output.append('<' + out_tag + ''.join(f' {k}="{html.escape(v, quote=True)}"' for k,v in out.items()) + '>')
        if tag not in VOID: self.stack.append((tag, out_tag, False))

    def handle_endtag(self, tag):
        found = next((i for i in range(len(self.stack)-1,-1,-1) if self.stack[i][0] == tag), None)
        if found is None: return
        for _, emitted, blocked in reversed(self.stack[found:]):
            if blocked: self.blocked -= 1
            elif emitted: self.output.append(f'</{emitted}>')
        del self.stack[found:]

    def handle_data(self, text):
        if not self.blocked: self.output.append(html.escape(text))

    def finish(self):
        for _, emitted, blocked in reversed(self.stack):
            if emitted and not blocked: self.output.append(f'</{emitted}>')
        return ''.join(self.output)


def import_dataset(src, dest):
    """Render the authorized theory dataset into dest; return catalog and provenance."""
    src, dest = src.resolve(), dest.resolve()
    dest.mkdir(parents=True,exist_ok=True)
    indexes = {slug:json.loads((src/slug/'index.json').read_text(encoding='utf8')) for slug in BOOKS}
    # Preserve original book ordering. Never copy problemIds or problem counts.
    slugs = sorted(BOOKS,key=lambda slug:indexes[slug]['book']['number'])
    ids = {}
    for slug in slugs:
        for c in indexes[slug]['chapters']:
            for tid in c['theoryIds']:
                if not re.fullmatch(r'[1-9][0-9]*', str(tid)):
                    raise ValueError(f'{slug}: invalid theory ID {tid!r}')
                if ids.setdefault(str(tid), f'{slug}/{tid}') != f'{slug}/{tid}':
                    raise ValueError(f'{slug}: ambiguous cross-book theory ID {tid}')
    result = {'version':'','base':'../dapchigi-kmle/','books':[],'entries':{},'assets':{}}
    provenance = {'repository':'https://github.com/shinmg33/KMLE-dictionary','authorizedOn':'2026-12-03',
                  'scope':'KMLE written-exam theory only; no problems, solutions, or CPX/OSCE', 'sources':{}}
    for slug in slugs:
        idx = indexes[slug]; book = {'id':slug,'title':idx['book']['title'],'chapters':[]}
        for c in idx['chapters']:
            book['chapters'].append({'id':str(c['id']),'title':c['title'],'theories':[f'{slug}/{tid}' for tid in c['theoryIds']]})
        result['books'].append(book)
        for tid in sorted({tid for c in idx['chapters'] for tid in c['theoryIds']}):
            source = src/slug/'theories'/f'{tid}.json'; raw = source.read_bytes(); data = json.loads(raw)
            if 'id' in data and str(data['id']) != str(tid):
                raise ValueError(f'{slug}/{tid}: source theory ID does not match the chapter')
            key = f'{slug}/{tid}'; assets = set()
            def copy_media(url):
                if not url.startswith('/media/'): raise ValueError(f'{key}: non-local theory media {url}')
                path = (src/slug/url.lstrip('/')).resolve()
                if not path.is_relative_to((src/slug/'media').resolve()) or not path.is_file(): raise ValueError(f'{key}: missing media {url}')
                content = path.read_bytes(); digest = hashlib.sha256(content).hexdigest()
                name = 'media/' + digest[:24] + path.suffix.lower()
                target = dest/name; target.parent.mkdir(parents=True,exist_ok=True)
                if not target.exists(): shutil.copyfile(path,target)
                elif hashlib.sha256(target.read_bytes()).hexdigest() != digest: raise ValueError('media hash collision')
                result['assets'][name] = digest[:16]; assets.add(name); return name
            parser = TheoryHTML(copy_media,ids); parser.feed(data['content']); body = parser.finish()
            script = f'theories/{slug}/{tid}.js'; file = dest/script; file.parent.mkdir(parents=True,exist_ok=True)
            payload = {'key':key,'html':body}
            text = 'globalThis.DAPCHIGI_THEORY_CONTENT ??= {}; globalThis.DAPCHIGI_THEORY_CONTENT[' + json.dumps(key) + '] = ' + json.dumps(payload,ensure_ascii=False) + ';\n'
            file.write_text(text,encoding='utf8',newline='\n'); result['assets'][script] = hashlib.sha256(file.read_bytes()).hexdigest()[:16]
            assets.add(script)
            chapters = [str(c['id']) for c in idx['chapters'] if tid in c['theoryIds']]
            headings = [plain(h) for h in re.findall(r'<h[234][^>]*>(.*?)</h[234]>',data['content'],re.S)]
            result['entries'][key] = {'title':data['title'],'book':slug,'chapters':chapters,'file':script,'files':sorted(assets),
                                      'bytes':sum((dest/a).stat().st_size for a in assets),'headings':headings}
            provenance['sources'][key] = {'sha256':hashlib.sha256(raw).hexdigest(),'internalLinks':sorted(parser.links)}
    if not ids or len(result['entries']) != len(ids):
        raise ValueError('Missing or duplicated theory entries')
    result['version'] = hashlib.sha256(json.dumps(result,ensure_ascii=False,sort_keys=True).encode()).hexdigest()[:16]
    total = sum((dest/a).stat().st_size for a in result['assets'])
    if total >= 1_000_000_000:
        raise ValueError('KMLE theory library exceeds the Pages size budget')
    return result, provenance


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dataset',type=Path,required=True); p.add_argument('--library',type=Path,required=True)
    args = p.parse_args(); dest = args.library.resolve()
    if __package__:
        from .refresh_kmle_theory import prepare, apply_release
    else:
        from refresh_kmle_theory import prepare, apply_release
    prepare(ROOT,args.dataset,dest)
    print(json.dumps(apply_release(ROOT,dest),ensure_ascii=False))


if __name__ == '__main__': main()
