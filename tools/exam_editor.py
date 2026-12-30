"""Stage exam PDFs and reproduce the source before changing the local bank."""
import base64
from collections import defaultdict
from io import BytesIO
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile

if __package__:
    from . import pdf_extraction as pdf, pdf_intake_registry as registry, standard_bank as bank
else:
    import pdf_extraction as pdf
    import pdf_intake_registry as registry
    import standard_bank as bank

require, digest, canonical = registry.require, registry.digest, registry.canonical
MAX_UPLOAD = 64 * 1024 * 1024
MAX_REQUEST = 8 * 1024 * 1024
ACTIONS = {'exam-upload', 'exam-page', 'exam-extract', 'exam-verify', 'exam-save', 'exam-discard'}
ACTIONS.update({'exam-start','exam-drafts','exam-resume','exam-update','exam-remove'})
ACTIONS.update({'exam-config','exam-share','exam-slice','exam-take','exam-unlink'})
# Extra conventions are suggestions only. The CLI's unattended classifier stays conservative.
PLAIN = re.compile(r'^(?:\[?(?:문항|문제|문|Q)\s*)?([1-9]\d{0,5})\s*(?:번[.):]?|[.)\]])\s*(?!\d)(.+)$')
KEY = re.compile(r'^(정\s*답|답안?|answer|key)\s*(?:[):：.]|\s+(?=[①-⑩\d]))\s*(.*)$', re.I)
SOLUTION = re.compile(r'^(해\s*설|풀이|explanation|solution)\s*[):：.]', re.I)
MARK = re.compile(r'^(?:[①-⑩]|\(\d+\)|\d+\)|[A-Ja-j가나다라마바사아자차ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ][.)])\s*(.*)$')
LEAK = pdf.LEAK


def header(line):
    if line.startswith(('문','[')) and (m:=PLAIN.match(line)):
        return m.groups()
    m = pdf.HEADER.match(line)
    if m:
        return m[1] or m[2], m[3]
    m = PLAIN.match(line)
    return m.groups() if m else None


def suggest(size, words, current):
    """Propose a partition. All page ink must still be accounted for after edits."""
    width, height = size
    rows = pdf.lines_from(words, width)
    parts = []
    bottom = 0
    for top, end, line, _ in rows:
        h = header(line)
        if h and re.match(r'^\d+\)',line) and current[0]=='question' and not line.endswith(('?', '？')):
            h = None
        if h:
            current = ('question', h[0])
        elif (KEY.match(line) or SOLUTION.match(line)) and current[1]:
            current = ('answer', current[1])
        if not parts or current != (parts[-1]['role'],parts[-1]['number']) or h:
            start = round((top+bottom)/2, 3) if parts else 0
            if parts:
                parts[-1]['rect'][3] = start
            parts.append(dict(role=current[0],number=current[1],rect=[0,start,width,height]))
        bottom = max(end,bottom)
    if not parts:
        parts = [dict(role='question',number='',rect=[0,0,width,height])]
        current = ('ignore','')
    elif len(parts)==1 and parts[0]['role']=='ignore':
        # Never silently discard a whole page whose numbering we could not parse.
        parts[0]['role']='question'
    return parts, current, any(row[3] for row in rows)


def scan_words(image,size):
    """Windows' built-in offline recognizer. OCR is never source evidence or a grading key."""
    if os.name!='nt':
        return []
    try:
        engine=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
        script=Path(__file__).with_name('exam_ocr.ps1').read_text(encoding='utf-8')
        buf=BytesIO()
        image.save(buf,'PNG')
        result=subprocess.run([str(engine),'-NoProfile','-NonInteractive','-Command',script],
                              input=buf.getvalue(),capture_output=True,timeout=25,check=True,
                              creationflags=subprocess.CREATE_NO_WINDOW)
        words=json.loads(result.stdout)
        if not isinstance(words,list) or not words or len(words)>12000:
            return []
        if not isinstance(words[0],list):
            words=[words]
        return [tuple(v*size[i%2]/image.size[i%2] for i,v in enumerate(word[:4]))+(word[4],)
                for word in words if len(word)==5 and isinstance(word[4],str)]
    except (OSError,subprocess.SubprocessError,ValueError,TypeError,KeyError):
        return []


def read_pages(raw, *, replay=None):
    require(0 < len(raw) <= MAX_UPLOAD and raw.startswith(b'%PDF-') and b'%%EOF' in raw[-4096:],
            '올바른 PDF 파일을 선택하세요. 최대 64 MB까지 지원합니다.')
    pages, total, chars = [], 0, 0
    current = ('ignore','')
    try:
        for size, words, graphics, image in pdf.read_pdf(raw, bounded=True):
            with image:
                chars += sum(len(w[4]) for w in words)
                require(chars <= 1_500_000 and len(words) <= 12000, '텍스트가 너무 많습니다. 시험을 나눠 올려 주세요.')
                buf = BytesIO()
                image.save(buf,'WEBP',lossless=True,method=3)
                data = buf.getvalue()
                total += len(data)
                require(total <= 220*1024*1024, '페이지 이미지가 너무 큽니다. 시험을 나눠 올려 주세요.')
                if replay is not None:
                    require(len(pages)<len(replay) and data==replay[len(pages)]['webp'],
                            '원문 페이지 재검사에 실패했습니다.')
                    ocr=replay[len(pages)]['ocr']
                else:
                    ocr=[] if words else scan_words(image,size)
                parts, current, wide = suggest(size, words or ocr, current)
                if wide and pdf.pdf_tables.grids(graphics):
                    wide = pdf.pdf_tables.unknown_gap(pdf.lines_from(words,size[0]), graphics)
                pages.append(dict(size=size,words=words,webp=data,parts=parts,ocr=ocr,graphics=graphics,
                                  caution='스캔 · 문자 인식' if ocr else '스캔 · 직접 전사' if not words else '다단 또는 표' if wide else
                                          '그림 또는 서식' if pdf.pdf_tables.manual(graphics) else ''))
    except ImportError as exc:
        raise ValueError('PDF 판독기가 필요합니다. 이 PC에서 python -m pip install -r requirements.txt 를 실행하세요.') from exc
    except Exception as exc:
        if isinstance(exc,ValueError) and re.search('[가-힣]',str(exc)):
            raise
        raise ValueError('PDF를 읽지 못했습니다. 손상, 암호, 페이지 회전을 확인하세요.') from exc
    require(pages,'비어 있는 PDF입니다.')
    return pages


def metadata(value, sha, root):
    require(isinstance(value,dict) and set(value)=={'sid','source','year','grade','section','numbers'},
            '시험 정보를 확인하세요.')
    sid, year, nums = value['sid'], value['year'], value['numbers']
    require(sid in [s['id'] for s in bank.read(root/'bank/manifest.json')['subjects']], '과목을 선택하세요.')
    bank.text(value['source'],'source',200)
    if value['section'] != '':
        bank.text(value['section'],'section',200)
    require(year is None or type(year) is int and 1900 <= year <= 2199,'연도를 확인하세요.')
    require(value['grade'] in (None,'1','2','3','4','5','6'),'학년을 확인하세요.')
    require(isinstance(nums,list) and 1 <= len(nums) <= 1000 and all(map(registry.number_ok,nums))
            and len(set(nums))==len(nums),'시험지의 문항 번호를 확인하세요. 1~1,000문항까지 등록할 수 있습니다.')
    return dict(value,documentId='exam-'+sha[:16])


def group_pages(pages, layout, meta):
    """Never accept page paths, dimensions or raw source text from the browser."""
    from PIL import Image
    require(isinstance(layout,list) and len(layout)==len(pages), '모든 페이지의 원문 영역을 확인하세요.')
    grouped = defaultdict(lambda:defaultdict(list))
    seen = set()
    expected = set(meta['numbers'])
    for i,(page,parts) in enumerate(zip(pages,layout),1):
        require(isinstance(parts,list) and 0 < len(parts) <= 250,f'{i}쪽 영역 수를 확인하세요.')
        specs = []
        for p in parts:
            require(isinstance(p,dict) and set(p)=={'role','number','rect'}, f'{i}쪽 영역 형식을 확인하세요.')
            role, n = p['role'],p['number']
            require(isinstance(n,str) and role in ('ignore','question','answer','shared'),f'{i}쪽 영역 종류를 선택하세요.')
            spec = dict(role=role,rect=p['rect'])
            if role=='ignore':
                spec['reason']='관리자가 제외한 페이지 영역'
            elif role=='shared':
                nums = [s.strip() for s in n.split(',')]
                require(len(nums)>=2 and len(set(nums))==len(nums) and set(nums)<=expected,
                        f'{i}쪽 공통 지문에 연결할 문항 번호를 쉼표로 구분하세요.')
                spec['numbers']=nums
            else:
                require(n in expected, f'{i}쪽에 예상 번호와 다른 영역이 있습니다. 문항 번호 {n or "(미입력)"}을 확인하세요.')
                spec['number']=n
            specs.append(spec)
        try:
            with Image.open(BytesIO(page['webp'])) as image:
                regions = pdf.planned_regions(specs,page['size'],page['words'],image,visual_review=True)
        except ValueError as exc:
            raise ValueError(f'{i}쪽 경계가 글자를 자르거나 영역이 비었거나 겹칩니다. 빈 여백을 따라 다시 나눠 주세요.') from exc
        for r in regions:
            numbers,role = r['identity']
            lines = r['lines'][:]
            if role=='ignore':
                continue
            suggestion=lines[:]
            if page['ocr'] and role!='shared':
                l,t,right,b=r['rect']
                words=[w for w in page['ocr'] if l<=(w[0]+w[2])/2<right and t<=(w[1]+w[3])/2<b]
                suggestion=[line[2] for line in pdf.lines_from(words,right-l)]
            if role=='question' and suggestion and (h:=header(suggestion[0])):
                # A block can continue a numbered list from a prior page.
                n = numbers[0]
                if not lines:
                    suggestion[0]=h[1]
                elif not (re.match(r'^\d+\)',lines[0]) and grouped[n]['questionPages']):
                    require(n==h[0] and n not in seen, f'{i}쪽 인쇄 번호 {h[0]}번이 중복되거나 지정한 문항 번호와 다릅니다.')
                    seen.add(n)
                    suggestion[0]=lines[0]=h[1]
            for n in numbers:
                entry = grouped[n]
                entry[role].extend(lines)
                entry[role+'Draft'].extend(suggestion)
                if not page['words']:
                    entry['scans'].append(role)
                entry[role+'Pages'].append(dict(src=f"assets/sources/{meta['documentId']}/p{i:04d}.webp",
                                              page=i,size=page['size'],rect=r['rect']))
                pdf.pdf_tables.collect(entry,role,entry[role+'Pages'][-1],page.get('graphics'))
                if page['caution']:
                    entry['warnings'].append(page['caution'])
    missing = [n for n in meta['numbers'] if not grouped[n]['questionPages']]
    require(not missing,'문제 영역이 없는 번호가 있습니다. '+', '.join(missing[:20]))
    return grouped


def candidate(n, entry):
    lines, answers = entry['questionDraft'], entry['answer']
    notes = list(dict.fromkeys(entry['warnings']))
    normalized = [re.sub(r'^(\d+)\)\s*',r'(\1) ',l) for l in lines]
    keys = pdf.answer_rows(['정답: '+m[2] if (m:=KEY.match(l)) else l for l in answers])
    try:
        try:
            fields = pdf.classify(normalized,keys)
        except ValueError:
            fields = pdf.classify(normalized,keys,True)
    except ValueError as error:
        fields = dict(stem='',choices=[],answer=[])
        for line in (s for l in lines for s in pdf.tokens(l)):
            m = MARK.match(line)
            if m:
                fields['choices'].append(m[1])
            elif fields['choices']:
                fields['choices'][-1]+=' '+line
            else:
                fields['stem']=(fields['stem']+'\n'+line).strip()
        notes.append({
            'Unreadable PDF text encoding':'판독되지 않은 기호가 있습니다.',
            'Missing, mixed, repeated or empty choice labels':'보기 번호의 순서·누락을 확인하세요.',
            'Repeated choice text':'같은 보기가 반복됩니다.',
            'Multiple numbered questions in a single region':'두 문항이 한 영역에 있습니다.',
            'Multiple answer keys in the same source region':'정답이 여러 줄에 표시됩니다.',
            'Ambiguous or amended answer':'이어지는 정답 또는 정정 표기가 있습니다.',
            'Answer or explanation marker inside question':'문제 영역에 정답 또는 해설 표시가 있습니다.',
            'Marked answer in source question or choices':'보기에 정답 표시가 있습니다.',
            'Explanation references an absent choice':'해설에 보기 수를 넘는 번호가 있습니다. 누락된 보기를 확인하세요.',
            'Unlabelled line inside choices; verify line wrapping and source labels':'보기 중간에 번호가 없는 줄이 있습니다.',
        }.get(str(error),'발문과 보기 경계를 확인하세요.'))
    if entry.get('pdfTables'):
        notes.append('표 범위와 셀 순서를 확인하세요.')
    if not entry['sharedPages'] and any(pdf.GROUP.search(l) for l in lines):
        notes.append('공통 지문과 연결된 문항 번호를 확인하세요.')
    if fields.get('choices') and len(fields['choices']) < 5 and any(
            re.search(r'그림|사진|다음 표|[Ff]igure',l) for l in lines):
        notes.append('그림 또는 표와 보기를 대조하세요.')
    ox = fields.get('oxAnswers') if not entry['scans'] else None
    if not fields['answer'] and not fields.get('shortAnswer') and not ox:
        notes.append('정답을 확정할 수 없어 채점을 보류했습니다.')
    if entry['scans']:
        fields['answer']=[]
        notes.append('스캔은 인식 오류가 있을 수 있습니다. 원문 정답을 직접 확인해 입력하세요.')
    if not lines:
        notes.append('원문을 보고 지문과 보기를 입력하세요.')
    evidence = {k:entry[k] for k in ('shared','question','answer','sharedPages','questionPages','answerPages')}
    draft = dict(number=n,stem=fields['stem'],choices=fields['choices'],answer=fields['answer'],
                 kind='ox' if ox else 'written' if fields.get('shortAnswer') else 'choice',
                 explanation='\n'.join(answers),hide=bool(entry['warnings'] and not entry['sharedPages']),
                 repeat='',reason='',reviewed=False,basis=digest(canonical(evidence)))
    return dict(draft=draft,labels=fields.get('choiceLabels',''),notes=notes,ox=ox,
                shared='\n'.join(entry['shared']),raw='\n'.join(lines),rawAnswer='\n'.join(entry['answerDraft']),
                regions=[dict(r,role=role) for role in ('shared','question','answer') for r in entry[role+'Pages']])


def confirmed(meta, n, entry, edit):
    initial = candidate(n,entry)
    before = initial['draft']
    require(isinstance(edit,dict) and set(edit)==set(before) and edit['number']==n and
            edit['basis']==before['basis'] and edit['reviewed'] is True,'원문과 대조한 뒤 검토 완료를 눌러 주세요.')
    choices, answer, explanation = edit['choices'],edit['answer'],edit['explanation']
    written = edit['kind']=='written'
    ox = edit['kind']=='ox'
    require(type(edit['hide']) is bool and (edit['kind'] in ('choice','written') or ox and initial['ox']),
            '유형과 원문 표시 설정을 확인하세요.')
    bank.text(edit['stem'],'stem')
    require(isinstance(choices,list) and (not choices if written or ox else 2<=len(choices)<=20),
            '선택형은 보기 2~20개, 주관식은 보기 없이 입력하세요.')
    for choice in choices:
        bank.text(choice,'choice',4000)
    require(isinstance(explanation,str) and not pdf.UNKNOWN.search('\n'.join([edit['stem'],*choices,explanation,*entry['shared']])),
            '판독되지 않은 문자를 원문과 대조해 수정하세요.')
    require(len({c.strip() for c in choices})==len(choices),'중복된 보기를 확인하세요.')
    require(not LEAK.search('\n'.join([edit['stem'],*choices,*entry['shared']])),
            '지문·공통 지문·보기에 정답이나 해설 표시가 있습니다. 영역과 전사를 확인하세요.')
    if LEAK.search('\n'.join(entry['question'])):
        require(edit['hide'],'문제 원문에 정답 표시가 있습니다. 풀이 후에만 보이도록 설정하세요.')
    if explanation != '':
        bank.text(explanation,'explanation')
        require(entry['answerPages'],'해설을 등록하려면 정답·해설 영역을 지정하세요.')
    require(not before['explanation'] or explanation,'원문 정답·해설을 모두 비울 수 없습니다.')
    fields = dict(stem=edit['stem'],choices=choices,answer=answer,shortAnswer=written,
                  intakeKind='written' if written else 'ungraded')
    if ox:
        require(len(edit['stem'].split(' / '))==len(initial['ox'])+1 and explanation==before['explanation'],
                'O/X 문장 구분과 원문 정답을 유지하세요. 불명확한 문항은 주관식으로 전환하세요.')
        fields.update(oxAnswers=initial['ox'],intakeKind='ox')
    if initial['labels'] and not written:
        require(len(choices)==len(initial['labels']),'한글 보기 표지와 보기 수가 다릅니다.')
        fields['choiceLabels']=initial['labels']
    bank.validate_key(fields,True)
    fields.pop('flag',None)  # make_question derives it from intakeKind.
    if answer:
        require(entry['answerPages'],'정답 근거 영역을 먼저 지정하세요.')
        def explicit(text):
            rows = pdf.answer_rows(['정답: '+m[2] if (m:=KEY.match(l)) else l for l in text.splitlines()])
            found = [m[1] for l in rows if (m:=pdf.ANSWER.match(l))]
            require(len(found)==1 and not pdf.uncertain_key(rows),'명확한 정답 한 줄이 필요합니다. 모호하면 채점을 보류하세요.')
            labels = fields.get('choiceLabels')
            try:
                return pdf.choice_key(found[0],list(labels) if labels else [str(i+1) for i in range(len(choices))],
                                      'letters' if labels else 'numeric',choices)
            except ValueError as exc:
                raise ValueError('정답 표기가 불확실합니다. 채점을 보류하세요.') from exc
        # For image-only evidence require an explicit, human-transcribed answer line.
        require(sorted(answer)==explicit(before['explanation'] or explanation),
                '원문 정답과 다릅니다. 정답 번호를 확인하거나 채점을 보류하세요.')
        if any(KEY.match(l) for l in explanation.splitlines()):
            require(sorted(answer)==explicit(explanation),'해설에 적힌 정답과 선택한 정답이 다릅니다.')
    q = pdf.make_question(meta,n,entry,fields)
    if explanation != before['explanation']:
        q['learnerExplanation']=explanation
    if edit['hide']:
        require(not entry['sharedPages'],'공통 지문에 답 표시가 있으면 공통 영역을 다시 나눠 주세요.')
        q['questionSourceAfterAnswer']=True
    if edit['repeat'] or edit['reason']:
        require(edit['repeat'] and edit['reason'],'재출제 문항 번호와 근거를 모두 입력하세요.')
        bank.text(edit['repeat'],'repeat',60)
        bank.text(edit['reason'],'reason',500)
        q['intakeRepeatOf']=dict(no=edit['repeat'],reason=edit['reason'])
    pdf.pdf_tables.attach(q,entry)
    return q


def published(page, parts):
    """Remove excluded material from the derived page, also for full-page viewers."""
    from PIL import Image
    if all(r['role']!='ignore' for r in parts):
        return page['webp']
    with Image.open(BytesIO(page['webp'])) as source:
        image=source.convert('RGB')
        for r in parts:
            if r['role']=='ignore':
                box=tuple(round(v*image.size[j%2]/page['size'][j%2]) for j,v in enumerate(r['rect']))
                image.paste('white',box)
        buf=BytesIO()
        image.save(buf,'WEBP',lossless=True,method=3)
        return buf.getvalue()


def plan(root, sha, pages, review):
    meta = metadata(review['meta'],sha,root)
    groups = group_pages(pages,review['layout'],meta)
    edits = review['edits']
    require(isinstance(edits,list) and len(edits)==len(meta['numbers']),'모든 문항을 검토해 주세요.')
    items = []
    for n,edit in zip(meta['numbers'],edits):
        try:
            items.append(confirmed(meta,n,groups[n],edit))
        except ValueError as exc:
            raise ValueError(f'{n}번 · {exc}') from exc
    doc = meta['documentId']
    media = {f'assets/sources/{doc}/p{i:04d}.webp':published(page,parts)
             for i,(page,parts) in enumerate(zip(pages,review['layout']),1)}
    record = dict(schemaVersion=1,documentId=doc,sid=meta['sid'],items=items,
                  sourceDocument=dict(sha256=sha,pages=list(media)),
                  mediaSha256={k:digest(v) for k,v in media.items()})
    record['receiptSha256']=digest(canonical(record))
    data = bank.base(root)
    bank.add_questions(root,data)
    require(doc+'.pdf' not in data['sourceDocuments'] and
            all(d.get('sha256')!=sha for d in data['sourceDocuments'].values()),'이미 등록한 PDF입니다.')
    history = {r[0] for r in bank.read(root/'bank/baseline-v2.5.4.json')['records']}
    require(not any(f"{meta['sid']}~{q['no']}" in history for q in items),'기존 문항 ID와 겹칩니다.')
    try:
        registry.add_record(data,record)
    except ValueError as exc:
        if 'verify duplicate' in str(exc):
            item, rest = str(exc).split(': verify duplicate',1)
            raise ValueError(f"{item.rsplit('-',1)[1]}번 · 재출제 근거를 확인하세요. 같은 과목의 기존 번호 {rest.split('numbers ')[-1] or '없음'}") from exc
        raise
    return record,media


def report(record):
    return dict(documentId=record['documentId'],count=len(record['items']),
                graded=sum(bool(q['answer']) for q in record['items']),
                written=sum(q['shortAnswer'] for q in record['items']),
                ox=sum(bool(q.get('oxAnswers')) for q in record['items']))


def install(build,record,media):
    """Caller holds the same admission lock used by individual edits and CLI intake."""
    root,doc = build.ROOT,record['documentId']
    target = registry.inside(root,f'content/intake/{doc}.json')
    folder = registry.inside(root,'assets/sources/'+doc)
    require(not target.exists() and not folder.exists() and not target.is_symlink() and not folder.is_symlink(),
            '같은 자료가 이미 있습니다. 문항집을 다시 확인하세요.')
    folder.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder.parent) as tmp:
        for key,body in media.items():
            (Path(tmp)/Path(key).name).write_bytes(body)
        folder.mkdir()
        receipt = False
        try:
            for path in Path(tmp).iterdir():
                path.rename(folder/path.name)
            registry.validate(record,root)
            build.atomic(target,canonical(record)+b'\n')
            receipt=True
            build.apply(audit=True)
        except BaseException:
            if receipt:
                target.unlink(missing_ok=True)
            shutil.rmtree(folder)
            raise


class Exam:
    """One active renderer. Saved reviews outlive the renderer and the launch secret."""
    def __init__(self,drafts=None):
        self.drafts=drafts
        self.clear()

    def clear(self):
        self.slices=[]
        self.raw = self.pages = self.job = self.ticket = self.sha = self.key = None

    def activate(self,raw,pages,job,key=None):
        self.slices=[]
        self.raw,self.pages,self.sha=raw,pages,digest(raw)
        self.job,self.ticket,self.key=job,None,key
        return dict(job=job,pages=[{k:p[k] for k in ('size','parts','caution')} for p in pages])

    def resume(self,build,key,share=None):
        raw,state,rev,updated=self.drafts.read(key)
        sha=digest(raw)
        require(all(d.get('sha256')!=sha for d in bank.read(build.ROOT/'bank/sources.json').values()),
                '이미 등록된 PDF입니다. 문항집을 확인하고 검토 사본은 삭제하세요.')
        pages=read_pages(raw)
        require([p['size'] for p in pages]==state['sizes'],'저장 당시와 원문 크기가 다릅니다. PDF 판독 환경을 확인하세요.')
        items=[]
        if state['basis']:
            base=state['basis']
            meta=metadata(base['meta'],sha,build.ROOT)
            groups=group_pages(pages,base['layout'],meta)
            for edit in state['edits']:
                n=edit['number']
                item=candidate(n,groups[n])
                require(item['draft']['basis']==edit['basis'],
                        f'{n}번 원문 판독 결과가 바뀌었습니다. 기존 검토본을 보존했습니다. PDF 판독 환경을 확인하세요.')
                item['original'],item['draft']=item['draft'],edit
                items.append(item)
        job=secrets.token_urlsafe(24)
        if share:
            require(state['step']==2 and items and share['rev']==rev,'문항 검토 단계의 최신 저장본을 선택하세요.')
            channel=self.drafts.link(key,rev,share['uid'])
            self.activate(raw,pages,job,key)
            indexes={}
            for item in items:
                for region in item['regions']:
                    # Multiple questions may refer to the same shared passage.
                    area=(region['page'],region['role'],tuple(region['rect']))
                    if area not in indexes:
                        indexes[area]=len(self.slices)
                        self.slices.append(region.copy())
                    region.clear()
                    region.update(index=indexes[area],role=area[1],page=area[0])
            return dict(job=job,channel=channel,meta={k:state['meta'][k] for k in ('sid','source','year')},
                        pos=state['pos'],items=items)
        self.drafts.claim(key,rev,job)
        session=self.activate(raw,pages,job,key)
        return dict(session,id=key,updated=updated,items=items,
                    **{k:state[k] for k in ('step','meta','form','layout','pg','pos')})

    def process(self,build,action,body):
        if action=='exam-config':
            source=(build.ROOT/'cloud-config.js').read_text(encoding='utf-8')
            config=json.loads(source.split('window.DAPCHIGI_CLOUD = ',1)[1].strip().removesuffix(';'))
            return {k:config[k] for k in ('projectId','appId','apiKey','authDomain')}
        if action=='exam-share':
            return self.resume(build,body['id'],body)
        if action in ('exam-take','exam-unlink'):
            result=body['result'] if action=='exam-take' else None
            if action=='exam-take':
                require(isinstance(result,dict) and set(result)=={'edits','pos'},'가져올 문항과 검토 위치를 확인하세요.')
            self.drafts.take(body['id'],body['channel'],body['uid'],result)
            if self.key==body['id']:
                self.clear()
            return dict(ok=True)
        if action=='exam-drafts':
            return dict(drafts=self.drafts.list())
        if action=='exam-resume':
            return self.resume(build,body['id'])
        if action=='exam-remove':
            self.drafts.remove(body['id'],body['rev'])
            if self.key==body['id']:
                self.clear()
            return dict(removed=True)
        if action=='exam-update':
            if 'meta' in body:
                metadata(body['meta'],'',build.ROOT)
            return self.drafts.update(body)
        if action=='exam-upload':
            sha = digest(body)
            require(all(d.get('sha256')!=sha for d in bank.read(build.ROOT/'bank/sources.json').values()),
                    '이미 등록한 시험지입니다. 문항집에서 기존 시험을 검색하세요.')
            require(not self.drafts or not self.drafts.exists(sha),
                    '이미 검토 중인 PDF입니다. 문항 목록에서 이어서 검토해 주세요.')
            return self.activate(body,read_pages(body),secrets.token_urlsafe(24))
        require(self.job and body['job']==self.job, '시험지 세션이 바뀌었습니다. 목록에서 이어서 검토해 주세요.')
        if action=='exam-slice':
            # The browser cannot request arbitrary crop coordinates for the account copy.
            from PIL import Image
            idx=body['index']
            require(type(idx) is int and 0<=idx<len(self.slices),'검토 이미지 번호를 확인하세요.')
            region=self.slices[idx]
            with Image.open(BytesIO(self.pages[region['page']-1]['webp'])) as page:
                box=tuple(round(v*page.size[i%2]/region['size'][i%2]) for i,v in enumerate(region['rect']))
                crop=page.crop(box).convert('RGB')
                for limit in (2048,1500,1100,800,560):
                    crop.thumbnail((limit,limit),Image.Resampling.LANCZOS)
                    buf=BytesIO()
                    crop.save(buf,'WEBP',quality=91)
                    if buf.tell()<=510000:
                        return dict(webp=base64.b64encode(buf.getvalue()).decode('ascii'))
            raise ValueError('검토 이미지가 너무 큽니다. 원문 영역을 나눠 주세요.')
        if action=='exam-start':
            metadata(body['meta'],self.sha,build.ROOT)
            # The browser represents integral coordinates as integers, including in
            # the evidence digest calculated at extraction. Preserve that encoding.
            require(body['layout']==[p['parts'] for p in self.pages],'처음 추출한 영역을 확인하세요.')
            state=dict(step=1,pg=0,pos=0,meta=body['meta'],form=body['form'],basis=None,edits=[],
                       layout=body['layout'],sizes=[p['size'] for p in self.pages])
            result=self.drafts.create(self.job,self.raw,state)
            self.key=result['id']
            return result
        if action=='exam-discard':
            self.clear()
            return dict(discarded=True)
        if action=='exam-page':
            idx = body['page']
            require(type(idx) is int and 1<=idx<=len(self.pages),'원문 쪽수를 확인하세요.')
            return dict(image=base64.b64encode(self.pages[idx-1]['webp']).decode('ascii'))
        if action=='exam-extract':
            self.ticket=None
            meta=metadata(body['meta'],self.sha,build.ROOT)
            groups=group_pages(self.pages,body['layout'],meta)
            return dict(documentId=meta['documentId'],items=[candidate(n,groups[n]) for n in meta['numbers']])
        review=body['review']
        if self.drafts:
            self.drafts.check(self.key,self.job,review)
        stamp=digest(canonical(review))
        if action=='exam-verify':
            self.ticket=None
            record,_=plan(build.ROOT,self.sha,self.pages,review)
            ticket=secrets.token_hex(24)
            self.ticket=(ticket,stamp,record['receiptSha256'])
            return dict(ticket=ticket,**report(record))
        previous,self.ticket=self.ticket,None
        require(action=='exam-save' and previous and previous[:2]==(body.get('ticket'),stamp),
                '변경한 내용을 다시 검증하세요.')
        record,media=plan(build.ROOT,self.sha,read_pages(self.raw,replay=self.pages),review)
        require(record['receiptSha256']==previous[2],'원문 재검사 결과가 다릅니다. 다시 추출하세요.')
        install(build,record,media)
        result=dict(saved=True,documentId=record['documentId'],count=len(record['items']))
        if self.key:
            try:
                self.drafts.finish(self.key)
            except ValueError:
                result['cleanupPending']=True
        self.clear()
        return result
