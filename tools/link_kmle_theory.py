"""Conservative, reproducible subject links; no fuzzy lexical-nearest guessing.

Titles, specific headings, and reviewed synonyms must occur in the question's
section, correct choice, or explanation. Distractor-only matches do not count.
Ambiguous top matches are left unlinked. Evidence is saved for review.
"""
import collections
import html
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
if __name__ == '__main__':
    sys.path.insert(0, str(ROOT))
from tools.theory_match import extend
PREFERRED = {'pedi':['book-59','book-60'],'og':['book-57'],'ob':['book-58'],
             'su':['book-66','book-67'],'pm':['book-65','book-68']}
MINOR = {'eye':'안과-','ent':'이비인후과-','derm':'피부과-','uro':'비뇨기과-',
         'ns':'신경과/신경외과-','os':'정형외과-','rm':'정형외과-','em':'응급의학과-'}
ALLOWED_BOOKS = {'pm':{'book-65','book-68'},'eye':{'book-56'},'ent':{'book-56','book-53','book-64'},
                 'derm':{'book-56','book-53','book-54','book-55','book-64','book-59'},
                 'os':{'book-56','book-53','book-54','book-55','book-67'},
                 'uro':{'book-56','book-53','book-54','book-57','book-63'},
                 'ns':{'book-56','book-54','book-67'}}
OVERRIDES = {
 # Primary topic of each new case (including cases with picture-only clues).
 ('ns','457'):'book-56/3929',
 ('ns','458'):'book-56/3927',
 ('ns','459'):'book-56/3936',
 ('ns','460'):'book-56/3934',
 ('ns','461'):'book-56/3926',
 ('ns','462'):'book-67/4341',
 ('ns','463'):'book-56/3926',
 ('ns','464'):'book-59/4733',
 ('ns','465'):'book-67/4341',
 ('ns','466'):'book-56/3937',
 ('ns','467'):'book-54/3877',
 ('ns','468'):'book-56/3927',
 ('ns','469'):'book-56/3934',
 ('ns','470'):'book-56/3978',
 ('ns','471'):'book-56/3927',
 ('ns','472'):'book-56/3979',
 ('ns','473'):'book-56/3926',
 ('ns','474'):'book-56/3980',
 ('ns','475'):None,
 ('ns','476'):'book-56/3980',
 ('ns','477'):'book-56/3981',
 ('neuro','1'):'book-56/3932',
 ('neuro','2'):'book-56/3965',
 ('neuro','3'):'book-56/3928',
 ('neuro','4'):'book-56/3937',
 ('neuro','5'):'book-56/3937',
 ('neuro','6'):'book-56/3937',
 ('neuro','7'):'book-56/3928',
 ('neuro','8'):'book-56/3928',
 ('neuro','9'):'book-56/3925',
 ('neuro','10'):'book-59/4083',
 ('neuro','11'):'book-59/4081',
 ('neuro','12'):'book-56/3932',
 ('neuro','13'):'book-56/3932',
 ('neuro','14'):'book-56/3948',
 ('neuro','15'):'book-56/3935',
 ('neuro','16'):'book-56/3934',
 ('neuro','17'):'book-60/4105',
 ('neuro','18'):'book-69/4424',
 ('neuro','19'):'book-56/3932',
 ('neuro','20'):'book-56/3925',
 ('neuro','21'):'book-69/4424',
 ('neuro','22'):'book-56/3947',
 ('neuro','23'):'book-56/3935',
 ('neuro','24'):'book-56/3932',
 ('neuro','25'):'book-56/3933',
 ('neuro','26'):'book-56/3937',
 ('neuro','27'):'book-56/3931',
 ('neuro','28'):'book-56/3928',
 ('neuro','29'):'book-56/3965',
 ('neuro','30'):'book-56/3932',
 ('eye','extra-048-748'):'book-56/3946',
 ('eye','extra-070-38'):'book-56/3938',
 ('eye','extra-084-328'):'book-56/3940',
 ('eye','extra-134-726'):'book-56/3941',
 ('eye','extra-156-210'):'book-56/3947',
 ('eye','extra-163-38'):'book-56/3947',
 ('eye','extra-163-179'):'book-56/3947',
 ('lm3','extra-011-580'):'book-71/4460',
 ('lm3','extra-013-661'):'book-60/4117',
 ('lm3','extra-017-697'):'book-55/3912',
 ('lm3','extra-018-359'):'book-55/3916',
 ('lm3','extra-018-751'):'book-54/3884',
 ('an','extra-125-254'):'book-56/3932',
 ('os','extra-086-312'):'book-56/3972',
 ('eye','pdf-0035'):None, ('eye','pdf-0037'):None,
 ('eye','pdf-0005'):'book-56/3942', ('eye','pdf-0365'):'book-56/3947',
 ('em','81'):None, ('em','170'):'book-67/4341',
 ('pedi','316'):'book-60/4114', ('pedi','590'):'book-60/4108',
 ('su','250'):None, ('su','955'):'book-61/4170', ('uro','317'):None,
 ('og','37'):'book-57/4028',
 ('og','35'):'book-57/4013', ('og','39'):'book-57/4013',
 ('og','130'):'book-57/4027', ('og','285'):'book-57/4014', ('og','741'):'book-57/4020',
 ('ob','326'):'book-58/4041', ('su','149'):None, ('su','584'):None,
 ('su','674'):'book-66/4299', ('pm','913'):'book-65/4259',
 ('pm','924'):'book-65/4294', ('pm','929'):'book-65/4253',
 ('lm3','pdf-0012'):'book-67/4333', ('os','pdf-0118'):'book-56/3969',
 ('cs','93'):'book-66/4325',
}
SYNONYMS = {
 '3832':'tetanus|파상풍', '3837':'vibrio vulnificus|비브리오 패혈증',
 '3843':'infectious mononucleosis|감염단핵구증|전염성 단핵구증',
 '3845':'인간면역결핍|human immunodeficiency', '3851':'clostridium difficile|clostridioides difficile',
 '3855':'syphilis|매독', '3860':'osteomyelitis', '3868':'갑상선기능항진|갑상샘기능항진|thyrotoxicosis',
 '3869':'graves disease|graves병', '3877':'고프로락틴혈증|hyperprolactinemia',
 '3878':'acromegaly', '3882':'요붕증|SIADH|diabetes insipidus',
 '3886':'당뇨병성 케톤산증|고삼투압성 고혈당|diabetic ketoacidosis',
 '3891':'pheochromocytoma', '3893':'cushing syndrome|쿠싱증후군',
 '3894':'고알도스테론증|primary aldosteronism', '3895':'addison disease|애디슨병',
 '3904':'통풍|가성통풍|gout|pseudogout', '3905':'systemic sclerosis|scleroderma',
 '3906':'osteoarthritis', '3907':'rheumatoid arthritis', '3908':'behcet|베체트',
 '3909':'sjogren|쇼그렌', '3910':'polymyositis|dermatomyositis|다발근육염|피부근육염',
 '3912':'systemic lupus|전신홍반성루푸스', '3915':'ankylosing spondylitis',
 '3917':'prostatitis', '3919':'요관결석|신결석|ureter stone|urinary stone|urolithiasis',
 '3920':'고환꼬임|고환염전|testicular torsion|급성부고환염',
 '3921':'정계정맥류|varicocele|음낭수종|hydrocele', '3922':'발기부전|erectile dysfunction|지속발기증',
 '3923':'전립선비대증|benign prostatic hyperplasia', '3924':'방광암|전립선암|신세포암|renal cell carcinoma',
 '3925':'meningitis|수막염', '3926':'glioblastoma|수막종|meningioma|교모세포종',
 '3928':'뇌경색|cerebral infarction|ischemic stroke',
 '3929':'지주막하출혈|거미막밑출혈|뇌내출혈|subarachnoid hemorrhage|intracerebral hemorrhage',
 '3930':'편두통|migraine|군발두통|긴장형두통', '3931':'뇌전증|epilepsy',
 '3933':'신경학적 검사|신경학적 진찰', '3934':'두개내압|뇌탈출|intracranial pressure|brain herniation',
 '3935':'다발경화증|중증근무력증|길랭바레|guillain-barre|myasthenia gravis|multiple sclerosis',
 '3936':'경막외혈종|경막하혈종|epidural hematoma|subdural hematoma',
 '3937':'파킨슨|parkinson|이상운동', '3938':'결막염|conjunctivitis',
 '3939':'각막염|keratitis|각막궤양|원추각막', '3940':'cataract', '3941':'glaucoma',
 '3942':'당뇨망막병증|당뇨망막증|diabetic retinopathy|망막동맥폐쇄|망막정맥폐쇄',
 '3943':'retinal detachment', '3944':'황반변성|macular degeneration', '3945':'uveitis',
 '3946':'눈물길|안와골절|안와봉와직염|다래끼|콩다래끼|chalazion|hordeolum',
 '3947':'사시|strabismus|약시|amblyopia', '3948':'optic neuritis',
 '3950':'중독학|일산화탄소 중독|아세트아미노펜 중독|유기인 중독|메탄올 중독',
 '3951':'열사병|heat stroke|동상|저체온증|hypothermia',
 '3952':'심폐소생술|cardiopulmonary resuscitation|BLS|ACLS',
 '3954':'전문 외상 소생술|ATLS|외상 초기평가',
 '3955':'편도염|편도주위농양|침샘염|타석증|sialolithiasis',
 '3956':'성대마비|후두암|후두연화증|성대결절', '3957':'sinusitis|축농증',
 '3958':'rhinitis', '3959':'epistaxis|비중격만곡', '3961':'외이도염|외이도진주종',
 '3962':'고막손상|고막천공', '3963':'otitis media|중이염|진주종성 중이염',
 '3964':'돌발성난청|감각신경성난청', '3965':'어지럼증|메니에르|이석증|전정신경염|BPPV',
 '3967':'rotator cuff tear|회전근개 파열', '3968':'calcific tendinitis',
 '3969':'동결견|오십견|adhesive capsulitis', '3970':'견관절탈구|어깨탈구',
 '3971':'대퇴골두무혈성괴사|발달성고관절이형성|legg-calve-perthes|대퇴골두골단분리',
 '3972':'골절치유|골절의 치유|불유합|부정유합|개방성골절',
 '3973':'구획증후군|compartment syndrome',
 '3974':'십자인대|반월상연골|meniscus|cruciate ligament',
 '3975':'족저근막염|무지외반증|hallux valgus|아킬레스건 파열',
 '3976':'carpal tunnel|손목터널', '3977':'방아쇠수지|듀피트렌|de quervain|주관증후군',
 '3978':'herniated disc|추간판탈출|수핵탈출', '3979':'spinal stenosis|척추관협착',
 '3980':'경추척수증|cervical myelopathy|후종인대골화증',
 '3982':'scabies', '3983':'농가진|봉와직염|단독|impetigo',
 '3984':'사마귀|전염성연속종|molluscum contagiosum',
 '3985':'백선|tinea|어루러기', '3986':'건선|psoriasis|편평태선|장미색비강진',
 '3987':'기저세포암|악성흑색종|basal cell carcinoma|melanoma|광선각화증',
 '3988':'천포창|유사천포창|pemphigus|pemphigoid', '3989':'백반증|vitiligo|기미',
 '3990':'여드름|원형탈모|acne|alopecia areata', '3991':'알레르기접촉피부염|자극접촉피부염|patch test',
 '3992':'지루피부염|동전모양습진|한포진', '3993':'스티븐스존슨|stevens-johnson|독성표피괴사용해|약물과민증후군',
 '3999':'PCOS|polycystic ovary', '4000':'무월경', '4004':'vaginitis|질칸디다증|세균질증',
 '4005':'pelvic inflammatory disease|골반염증성질환', '4007':'불임 평가|불임의 평가|난임검사',
 '4008':'체외수정|보조생식', '4009':'urinary incontinence', '4010':'골반장기탈출',
 '4019':'포상기태|융모암|hydatidiform mole', '4020':'cervical cancer',
 '4021':'endometrial cancer', '4024':'자궁평활근종|uterine myoma',
 '4025':'endometriosis', '4027':'자궁선근증|adenomyosis', '4028':'menopause',
 '4030':'정상 분만', '4033':'전치태반|태반조기박리|placenta previa|placental abruption',
 '4034':'산후출혈|산후 출혈',
 '4035':'산욕기|유방울혈', '4036':'산전진찰|산전관리', '4037':'산전진단|목덜미투명대|목덜미 투명대|융모막융모생검',
 '4039':'양수과다증|양수과소증|전치혈관|태반유착',
 '4041':'전자간증|자간증|임신중독증|임신성고혈압|preeclampsia|eclampsia',
 '4042':'비수축검사|태아생물리학계수|태아안녕평가|생물리학적계수',
 '4045':'임신성당뇨병|임신성당뇨|gestational diabetes',
 '4057':'소아특발관절염|소아류마티스관절염', '4058':'henoch-schonlein|헤노흐|IgA혈관염',
 '4059':'kawasaki|가와사키', '4063':'선천부신과형성|congenital adrenal hyperplasia',
 '4062':'선천갑상샘저하증|선천성갑상샘저하증|선천갑상선저하증|congenital hypothyroidism',
 '4064':'precocious puberty', '4074':'intussusception', '4075':'유문협착|pyloric stenosis',
 '4070':'변비|소아변비', '4078':'hirschsprung|히르슈스프룽', '4086':'cerebral palsy',
 '4089':'급성사구체신염|PSGN', '4090':'nephrotic syndrome',
 '4093':'심방중격결손|심실중격결손|동맥관개존', '4094':'팔로네징후|활로4징후|대혈관전위',
 '4096':'atopic dermatitis', '4097':'천식|asthma',
 '4101':'면역혈소판감소증|특발성혈소판감소|면역혈소판감소자색반병',
 '4105':'소아의 정상 발달|원시반사|성장과 발달|발달선별',
 '4106':'모유수유|영아영양', '4113':'신생아황달|핵황달',
 '4114':'신생아소생술|신생아가사',
 '4115':'태변흡인|신생아호흡곤란|기관지폐이형성', '4116':'예방접종',
 '4254':'역학의 기본 원리', '4255':'환자대조군|코호트연구|역학연구방법',
 '4256':'통계의 활용|카이제곱|분산분석|t-검정|생존분석|로지스틱회귀',
 '4259':'건강수준의 측정|질병 및 사망분포', '4260':'타당도와 신뢰도|교란변수|선택바이어스|민감도|특이도',
 '4277':'사회보험|의료보장|사회보장', '4278':'진료비지불|포괄수가|행위별수가',
 '4279':'소음성 난청', '4280':'수완진동|진동증후군|전리방사선', '4281':'잠함병|감압병',
 '4287':'진폐증|규폐증|석면폐|탄광부진폐', '4290':'납중독|수은중독|카드뮴|비소중독',
 '4291':'벤젠|톨루엔|노말헥산|유기용제', '4292':'황화수소|자극성가스|질소산화물',
 '4295':'hepatocellular carcinoma|간세포암', '4302':'담낭염|cholecystitis',
 '4303':'담관염|cholangitis|총담관결석', '4307':'appendicitis|충수염',
 '4309':'장폐색|장폐쇄|ileus', '4311':'위암', '4313':'위장관기질종양|GIST',
 '4315':'섬유선종|fibroadenoma|유방농양', '4316':'breast cancer|유방암',
 '4317':'pancreatic cancer', '4319':'서혜부탈장|대퇴탈장|복벽탈장|inguinal hernia',
 '4320':'치핵|치열|치루|항문농양', '4321':'복부대동맥류', '4324':'버거병|buerger',
 '4325':'심부정맥혈전|deep vein thrombosis', '4326':'하지정맥류',
 '4331':'장관영양|경정맥영양|고영양법', '4333':'수혈부작용|수혈이상반응',
 '4334':'창상치유|창상봉합|wound healing|봉합사', '4338':'혈흉|동요가슴|flail chest',
 '4341':'spinal cord injury|척수손상', '4342':'burn|화상',
}


def norm(text):
    text = html.unescape(re.sub('<[^>]+>', ' ', text)).lower()
    for a,b in [('갑상선','갑상샘'),('전립선','전립샘'),('지주막','거미막'),('유두종','유두종')]: text=text.replace(a,b)
    return re.sub(r'[^가-힣a-z0-9]', '', text)


def load():
    return json.loads((ROOT/'theory-index.js').read_text(encoding='utf8').removeprefix('globalThis.DAPCHIGI_THEORY_INDEX = ').rstrip(';\n'))


def main_explanation(q):
    """Use the same foreground text as the learner, excluding old answer variants."""
    for text in [q.get('learnerExplanation'),q.get('questionExplanation'),q.get('recoveredExplanation')]:
        if text:return html.unescape(re.sub('<[^>]+>',' ',text))
    raw=q.get('originalAnswerText','')
    body=html.unescape(re.sub('<[^>]+>',' ',q.get('bodyHtml','')))
    return raw or (body if q.get('imported') else '')


def explicit_focus(text,alias):
    # A positive diagnosis or named central concept in the opening explanation.
    # Never promote a differential, negation, or later wrong-option discussion.
    opening=re.split(r'오답|[①②③④⑤]\s*[:.]|(?:\n|^)\s*[1-5][.)]\s|\n\s*\d+번[.]',text)[0][:400]
    for sentence in re.split(r'\n|(?<=[.!?])\s+',opening):
        value=norm(sentence)
        if alias not in value or re.search(r'아니|배제|없으|없다|감별|반면|비교|예방|다음으로|경우|때고려',value):continue
        if re.search(r'(?:진단|의심되는질환|의심되는진단|원인질환)'+re.escape(alias),value):return True
        if re.search(re.escape(alias)+r'(?:이|가|에|을|를)?(?:의심|해당|입니다|이다|의전형|소견)',value):return True
    return False


def main():
    index = load(); entries = index['entries']; books = {b['id']:b for b in index['books']}
    candidates = {}
    for key,e in entries.items():
        title = e['title']; raw_aliases = [title] + SYNONYMS.get(key.split('/')[1], '').split('|')
        # Specific subtopics from headings, never generic 'diagnosis/treatment'.
        headings = [re.sub(r'^\s*[\d.()\s]+','',h) for h in e['headings']]
        headings = [h for h in headings if 4 <= len(norm(h)) <= 30 and re.search(r'(염|증|병|암|종양|손상|탈구|박리|폐쇄)$',h)]
        aliases = [(norm(a),a,False) for a in raw_aliases if a and len(norm(a))>=2]
        aliases += [(norm(h),h,True) for h in headings]
        candidates[key] = aliases
    data = json.loads((ROOT/'question-bank.js').read_text(encoding='utf8')[18:-2]); links={}; report={}; counter=collections.Counter()
    for subject in data['subjects']:
        sid=subject['id']
        for q in subject['items']:
            text = main_explanation(q)
            # Wrong-option explanations and old-year variants should not outrank the main explanation.
            opening = re.split(r'오답|[①②③④⑤]\s*[:.]',text)[0][:700]
            correct=' '.join(q['choices'][a-1] for a in q['answer'] if 1<=a<=len(q['choices']))
            zones={k:norm(v) for k,v in {'section':q.get('section',''),'correct':correct,'stem':q['stem'],'opening':opening}.items()}
            ranked=[]
            for key,aliases in candidates.items():
                entry=entries[key]; signals=[]
                if sid in ALLOWED_BOOKS and entry['book'] not in ALLOWED_BOOKS[sid]:continue
                if entry['book']=='book-56' and sid in {'eye','ent','derm','os','uro','ns'} and not any(c['title'].startswith(MINOR[sid]) for c in books['book-56']['chapters'] if c['id'] in entry['chapters']):continue
                for alias,raw,heading in aliases:
                    if alias in {'치료','진단','검사','원인','임상양상','기타질환','항문','의식','갑상샘','흉통','항생제','기타손상','홍반'}:continue
                    # Short acronyms require token boundaries, not parts of words.
                    if raw.isascii() and len(alias)<=4:
                        original=' '.join([q.get('section',''),correct,q['stem'],opening])
                        if not re.search(r'(?<![A-Za-z])'+re.escape(raw)+r'(?![A-Za-z])',original,re.I):continue
                    if len(alias)<=2:
                        original=' '.join([q.get('section',''),correct,q['stem'],opening])
                        if not re.search(r'(?<![가-힣A-Za-z])'+re.escape(raw)+r'(?:[이가의로는을를와과]|(?=\s|$|[,.)]))',original):continue
                    found=[(z,w) for z,w in [('section',15),('correct',24),('opening',10),('stem',8)] if alias in zones[z]]
                    if not found:continue
                    # Long correct statements often mention a complication or a
                    # differential, not the topic. Only a named answer is decisive.
                    short_answer = bool(zones['correct']) and len(zones['correct']) <= len(alias)+12 and len(alias)/len(zones['correct'])>=0.5
                    if not short_answer:found=[(z,w) for z,w in found if z!='correct']
                    direct_stem = bool(re.search(re.escape(alias)+r'(?:에대한|에관한|의특징|의진단|의치료|의원인|의병태|의증상|의분류)',zones['stem']))
                    has_section=any(z=='section' for z,w in found)
                    has_answer=any(z=='correct' for z,w in found)
                    has_focus=not heading and len(alias)>=3 and not re.search(r'옳|틀|아닌|잘못|맞는|가장흔',zones['stem']) and explicit_focus(text,alias)
                    if has_focus:found.append(('diagnosis',19))
                    if not has_section and not has_answer and not direct_stem and not has_focus:
                        # A disease in the history or the explanation alone is not
                        # enough to identify what this question is actually testing.
                        continue
                    if len(found)<2 and not has_answer and not direct_stem and not has_focus:continue
                    if not found:continue
                    score=max(w for z,w in found) + min(3,len(found)-1) + min(1.5,len(alias)/15)
                    if heading:score-=2
                    # A general title with only two characters requires more than a body mention.
                    if len(alias)<=2 and all(z not in {'section','correct'} for z,w in found):continue
                    if entry['book'] in PREFERRED.get(sid,[]):score+=2.5
                    if entry['book']=='book-56' and any(c['title'].startswith(MINOR.get(sid,'!!')) for c in books['book-56']['chapters'] if c['id'] in entry['chapters']):score+=2.5
                    if sid=='pedi' and entry['book'] not in ['book-59','book-60']:score-=2
                    if sid!='pedi' and entry['book'] in ['book-59','book-60']:score-=3
                    signals.append((score,raw,[z for z,w in found],heading))
                if signals:
                    best=max(signals);ranked.append((best[0],key,best[1],best[2],best[3]))
            ranked.sort(reverse=True)
            if not ranked or ranked[0][0]<11:continue
            top=ranked[0];runner=ranked[1] if len(ranked)>1 else None
            if runner and top[0]-runner[0]<2.5:continue
            links.setdefault(sid,{})[q['no']]=top[1]
            report.setdefault(sid,{})[q['no']]={'target':top[1],'title':entries[top[1]]['title'],'term':top[2],'zones':top[3],'score':round(top[0],2),'runnerUp':runner[1] if runner else None}
            counter[sid]+=1
    for (sid,no),target in OVERRIDES.items():
        assert any(s['id']==sid and any(q['no']==no for q in s['items']) for s in data['subjects'])
        links.setdefault(sid,{}).pop(no,None);report.setdefault(sid,{}).pop(no,None)
        if target:
            assert target in entries
            links[sid][no]=target;report[sid][no]={'target':target,'title':entries[target]['title'],'review':'Reviewed question focus rather than incidental disease or broad source section.'}
    extra=extend(data,entries,SYNONYMS,OVERRIDES,links,report,main_explanation)
    for sid,records in extra.items():
        for no,targets in records.items():
            links[sid][no]=[links[sid][no],*targets]
    counter=collections.Counter({sid:len(v) for sid,v in links.items()})
    (ROOT/'kmle-links.js').write_text('globalThis.DAPCHIGI_KMLE_LINKS = '+json.dumps(links,ensure_ascii=False)+';\n',encoding='utf8')
    (ROOT/'content/kmle-link-review.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Linked',sum(counter.values()),'of',sum(len(s['items']) for s in data['subjects']),'questions:',dict(counter))


if __name__=='__main__':main()
