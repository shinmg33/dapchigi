"""Reproducible links from positive answers, focused syllabus units and theory content.
No question uses another question's answer or an unselected choice to find a topic.
"""
import collections
import re
from tools.theory_topics import SECTIONS

EXTRA = {
 3834:'요도염|임균성요도염|클라미디아|gonorrhea|trichomonas',3841:'genital herpes|성기단순포진|음부포진',3842:'herpes zoster|대상포진',3845:'HIV|AIDS',
 3906:'퇴행성관절염',3918:'요도손상|요도파열|신장손상|방광파열',3919:'요로돌|요관돌|신장결석|요로결석증',3920:'부고환염|고환염',3924:'방광종양|전립샘암|요로상피암|renal cell carcinoma',
 3926:'뇌수막종|신경교종|별아교세포종|신경초종|glioma|교모세포종|뇌하수체선종',3927:'윌리스환|circle of willis|willis circle',3928:'허혈뇌졸중|급성뇌경색|뇌경색증|허혈성뇌졸중|일과성허혈발작',
 3929:'뇌실질내출혈|뇌동맥류|동맥류파열|뇌출혈|SAH|거미막밑출혈',3933:'신경학적검사|바빈스키',3934:'뇌압상승|뇌압항진|뇌압조절|두개강내압|GCS|glasgow coma scale',3936:'뇌진탕|경막바깥혈종|외상성뇌손상|급성경막밑혈종|만성경막하혈종|두부외상',
 3938:'유행각결막염|결막출혈|결막하출혈|익상편|군날개|알레르기결막염',3939:'각막이식|각막혼탁|각막미란|각막궤양|헤르페스각막염',3941:'안압상승|폐쇄각|개방각|녹내장성',3942:'망막중심동맥|중심망막동맥|망막중심정맥|분지망막정맥|망막혈관폐쇄|당뇨병성망막|당뇨망막|망막동맥폐쇄증|망막정맥폐쇄증',
 3943:'망막열공|열공망막박리',3944:'노인성황반변성|황반변성|나이관련황반|연령관련황반|드루젠|drusen',
 3945:'홍채염|앞포도막염',3946:'안검하수|눈꺼풀처짐|눈꺼풀속말림|안검내반|눈물주머니염|코눈물관|비루관|안와연조직염|안와골절|안와바닥골절|갑상샘눈병증|갑상샘안병증',
 3947:'내사시|외사시|가림치료|가림검사|간헐외사시',3949:'전방출혈|화학눈손상|안구파열',
 3950:'일산화탄소중독|유기인산|유기인제|유기인계|해독제|아세트아미노펜|파라쿼트|파라콰트|살리실산중독|naloxone|flumazenil|pralidoxime|organophosphate|acetaminophen|paraquat|벤조디아제핀중독',
 3951:'열탈진|열경련|열사병|고산병|잠수병|감압병|익수',3952:'가슴압박|흉부압박|심정지|심폐소생|기도폐쇄|기본소생술|전문소생술|제세동|심장정지|CPR|AED',3953:'자발순환회복|목표체온|심정지후|ROSC',
 3954:'일차평가|일차조사|다발성외상|중증외상',3955:'편도주위|편도절제술|타액선종양|침샘종양|이하선종양|편도비대|편도염|구개편도',3956:'성대폴립|성대용종|성대결절|성문암|후두유두종',
 3957:'부비동염|비부비동염',3958:'알레르기비염|혈관운동성비염',3959:'코피|코뼈골절|비골골절|비중격혈종',3961:'외이도염|귀바퀴혈종|이개혈종',3963:'삼출중이염|중이진주종|고막절개술|환기관삽입술',3964:'전음성난청|감각신경난청|노인성난청|돌발난청|소음성난청',3965:'양성돌발성두위현훈|양성돌발성체위성|양성돌발두위|전정신경세포염|메니에르병|이석정복술|에플리|epley|dix hallpike',3966:'안면신경마비|얼굴신경마비|벨마비|벨씨마비|이경화증|Bell palsy',
 3967:'극상근파열|회전근개|rotator cuff',3970:'어깨관절탈구|견관절전방탈구',3971:'대퇴골두골단|대퇴골두괴사|고관절이형성증|페르테스',3972:'구축성골절|개방골절|개방성골절|골유합|성장판손상|salter harris',
 3974:'전방십자인대|후방십자인대|반월연골판|반월판|lachman|mcmurray|ACL tear',3975:'발목인대|아킬레스건|족저근막',3976:'수근관|손목굴증후군',3977:'방아쇠손가락|외측상과염|드퀘르벵|주관터널증후군',3978:'추간판탈출증|추간판탈출|허리디스크|수핵탈출증|추간판수핵탈출|HIVD|HNP',3979:'척추관협착증|신경인성파행|척추강협착증|spinal canal stenosis',3980:'경추증성척수증|경추척수병증|척수증|후종인대골화증',3981:'척추측만증|척추옆굽음증|척추전방전위증',
 3982:'scabies|옴진드기',3983:'농가진|단독증|봉와직염|impetigo',3984:'사마귀|물사마귀|전염성연속종|molluscum|verruca',3985:'무좀|피부사상균|칸디다피부염|백선증',3986:'판상건선|장미색잔비늘증|편평태선',3987:'편평세포암|기저세포암종|흑색종|지루각화증|악성흑색종',3988:'수포성유천포창|유천포창|보통천포창|물집유사천포창',3989:'멜라닌세포|백색증',3990:'원형탈모증|남성형탈모|여드름|주사피부염',3991:'접촉피부염|첩포검사|접촉성피부염',3993:'SJS|TEN|다형홍반|약물과민반응|스티븐존슨',3996:'쾨브너|피부조직검사|진피층|표피층',
 3997:'응급피임|경구피임|자궁내장치|레보노르게스트렐',3998:'난소꼬임|난소염전|난소낭종|난소기형종|난소종괴',4002:'뮐러관무발생|안드로겐불응|고환여성화',4003:'아셔만증후군|조기난소부전',4004:'칸디다질염|질편모충|트리코모나스|세균성질증|세균성질염|외음질칸디다증',4005:'난관난소농양|골반내염증|골반염증',4007:'난임검사|불임검사|자궁난관조영술',4008:'체외수정|난소과자극',4009:'긴장성요실금|복압요실금|절박요실금',4010:'자궁탈출|골반장기탈출',4011:'미성숙기형종|난황낭종양|미분화세포종',4012:'과립막세포종|크루켄베르크',4014:'난소암|난소상피암',4019:'포상기태|융모상피암|융모성질환',4022:'인유두종바이러스|HPV 백신',4023:'질확대경|원추절제술|자궁경부상피내|자궁목상피내|ASCUS|HSIL|LSIL|CIN',4025:'자궁내막종|초콜릿낭종',4026:'자궁내막과다증식',4027:'자궁선근증',4028:'갱년기|호르몬대체요법',
 4033:'태반조기박리|전치태반',4034:'산후출혈|자궁무력증|자궁이완증|산후대량출혈',4037:'양수검사|융모막검사|융모막융모|양수천자|쿼드검사|태아염색체|NIPT',4039:'양수과소|양수과다|태반유착|탯줄탈출|제대탈출',4040:'계류유산|절박유산|불완전유산|습관성유산|반복유산',4041:'자간전증|중증전자간증|전자간증|HELLP',4042:'무자극검사|비수축검사|비자극검사|태아안녕|NST',4043:'후기감속|가변성감속|지연감속|태아심박동감속|태아심박수감소',4045:'임신당뇨|임신성당뇨|gestational diabetes',4049:'난관임신|자궁밖임신',4050:'자궁목무력증|자궁경부무력증|자궁경부봉합술',4051:'조기양막파열|조기양막파수|만삭전조기양막|PPROM',4052:'조기진통|조산진통|자궁수축억제제',4054:'자궁내성장지연|태아성장제한|태아발육지연',
 4055:'홍역|볼거리|돌발진|감염홍반|파보바이러스|유행성이하선염|수족구병|전염단핵구증',4056:'성홍열|백일해',4060:'발달성고관절|대퇴골두무혈성',4061:'성장호르몬결핍|가족성저신장|체질성성장지연',4068:'면역글로불린결핍|중증복합면역결핍|무감마글로불린혈증|만성육아종병|디조지증후군',4076:'십이지장폐쇄|장폐쇄증',4081:'열성경련|열성발작|경련지속상태',4082:'영아연축|결신발작|소발작|웨스트증후군',4083:'세균성수막염|뇌수막염|바이러스수막염',4084:'신경섬유종증|결절경화증|스터지웨버',4085:'뒤센|근이영양증|근육퇴행위축|길랭바레|길랑바레|Duchenne',
 4093:'VSD|ASD|PDA|심실사이막결손|심방사이막결손|대동맥축착',4094:'팔로사징|팔로4징|팔로네징|활로4징|대혈관전위|대동맥전위|TOF|TGA',4098:'급성림프모구|급성림프구성|급성골수성백혈병',4099:'신경모세포종|신경모세포암|윌름스종양|윌름종양|neuroblastoma',4100:'철결핍빈혈|철결핍성빈혈|유전구형적혈구증',4102:'크룹|급성후두개염|croup',4103:'급성모세기관지염|세기관지염|마이코플라스마폐렴|미코플라스마폐렴|RSV',4105:'발달이정표|모로반사|파악반사|정상발달|원시반사',4106:'모유수유|이유식|비타민D결핍|구루병',4108:'경구수액|경구수분보충|탈수교정',4112:'괴사성장염|괴사장염|신생아담즙정체',4115:'유리질막병|태변흡인|태변흡입|일과성빈호흡|폐표면활성제|기관지폐이형성증|신생아호흡곤란',4116:'예방접종|예방주사|백신접종',4117:'터너증후군|다운증후군|클라인펠터|에드워드증후군|파타우증후군|염색체결실',4118:'페닐케톤뇨|갈락토스혈증|요소회로',
 4174:'대동맥박리|aortic dissection',4177:'방실차단|AV block',4180:'심방세동|심방조동|atrial fibrillation|atrial flutter',4181:'상심실성빈맥|PSVT',4183:'심실빈맥|ventricular tachycardia',4184:'심실세동|ventricular fibrillation',4192:'심장압전|심낭압전|심장눌림|cardiac tamponade',4213:'심근경색|STEMI|불안정협심증|급성관상동맥|myocardial infarction',
 4158:'위궤양|십이지장궤양',4165:'크론병|궤양성대장염',4169:'결장암|직장암|결장직장암|가족성선종성용종증|린치증후군',4170:'장간막동맥색전|창자간막동맥색전|허혈성대장염|장간막허혈',
 4226:'저나트륨혈증|고나트륨혈증',4227:'저칼륨혈증|고칼륨혈증|고칼륨혈증',4244:'아나필락시스|anaphylaxis|아나필락틱',4248:'식품알레르기|우유알레르기',
 4251:'자율성존중|악행금지|선행의원칙|의료윤리',4252:'이차발병률|2차발병률|집단면역|기초감염재생산|잠복기|감염력|병원력|독력',4255:'코호트|환자대조군|단면연구|생태학적연구|무작위배정|비뚤림|짝짓기|교차연구',4256:'귀무가설|표준오차|신뢰구간|중앙값|정규분포|상관계수|비모수|회귀분석|검정력|분산분석|카이제곱|t검정',4259:'표준화사망|사망률|발생률|유병률|비례사망|기대여명|장애보정|DALY|기여위험도',4260:'양성예측도|음성예측도|양성예측치|음성예측치|특이도|민감도|선택비뚤림|교란요인|교란변수|정보바이어스|회상바이어스|타당도|신뢰도',
 4261:'건강신념모형|계획된행동|범이론적|사회인지이론|건강행동',4270:'지역사회보건|BPRS|지역사회진단',4276:'의료의질|구조과정결과|도나베디안',4278:'행위별수가제|인두제|포괄수가제|총액계약제|진료비지불|본인부담상한제',4284:'산업재해보상|휴업급여|산재보험',4287:'석면폐증|규폐증|진폐증',4290:'수은중독|납중독|망간중독|카드뮴|크롬중독|비소중독|미나마타|이타이이타이',4294:'위해성평가|노출평가|위험성확인',
 4307:'충수돌기염|막창자꼬리염|급성충수염',4312:'덤핑증후군|위절제후증후군|수입각증후군',4315:'유관내유두종|관내유두종|유방섬유선종|섬유낭성변화',4320:'항문주위농양|항문샛길|치핵|치루|치열',4328:'패혈성쇼크|저혈량성쇼크|신경성쇼크|분포성쇼크|septic shock|hypovolemic shock',4331:'경장영양|정맥영양|경관영양|경정맥영양|TPN',4332:'신선동결혈장|농축적혈구|동결침전제제|혈소판수혈|농축혈소판|대량수혈|FFP',4333:'수혈관련|수혈후|수혈이상반응|용혈성수혈|수혈부작용|TRALI|TACO|수혈반응',4334:'상처치유|상처회복|창상치유|봉합사|창상봉합',4338:'긴장성기흉|개방성기흉|혈흉|연가양흉부|흉부외상',4339:'복부외상|비장손상|간손상',4341:'척수쇼크|척수손상|척수후유증|중심척수증후군|전척수증후군|브라운세카르',4342:'화상면적|파크랜드|parkland|전층화상|화상환자',
 4369:'연명의료|사전연명의료의향서',4370:'응급의료에관한법률',4389:'진단서발급',4423:'자폐스펙트럼|자폐증|주의력결핍|ADHD',4465:'철결핍성빈혈|iron deficiency anemia',4468:'용혈빈혈|용혈성빈혈',4472:'파종성혈관내응고|범발성혈관내응고|DIC',4478:'hemophilia|혈우병',4488:'ARDS|급성호흡곤란증후군',4491:'COPD|만성폐쇄폐질환',4505:'폐동맥색전|폐혈전색전|pulmonary embolism',4506:'폐선암|소세포폐암|비소세포폐암|폐암',4516:'흉막삼출액|흉수천자|악성흉수',4517:'자연기흉|자발성기흉|pneumothorax',
}

# Avoid generic headings, risk factors or off-topic historical conditions.
STOP = set('총론 개요 정의 분류 진단 치료 예방 검사 예방접종 감염 소아 원인 수술 경과 증상 역학 기준 관리 방법 증후군 진단및치료 치료및예방 임상양상 치료방법 합병증 검사소견 항생제 일반원칙 임상소견 신체검사 병태생리 검사방법 적응증 위험인자 감별진단 진단기준 진단방법 진단검사 기타 주의사항 문제풀이 원칙 간호 특징 해부학 병리학 수술적치료 약물치료 내과적치료 응급처치 비수술적치료 외과적치료 산소투여 이상반응 약물 분만 방사선치료 진단적접근 신경계 진단과치료 clinicalfeatures 치료원칙 치료법 예후 원인균 잠복기 고혈압 당뇨병 비만 두통 의식 구토 설사 복통 발열 흉통 혈뇨 황달 유산 빈혈 수혈 폐렴 쇼크 약물중독 초기치료 진단과검사 접근법 병력청취 혈액검사 영상검사 조직검사 치료의원칙 대상 적응 금기 간손상'.split())
HEADING_END = re.compile(r'(?:감염|병|증|염|질환|장애|종양|손상|탈구|박리|폐쇄|암|골절|중독|마비|경색|혈종|파열|협착|이상|빈혈|백혈병|백신|수술|출혈|경화|결핍|증후군|형성|쇼크|검사|syndrome|disease|itis|oma|fracture|cancer|palsy|injury)$')
PREFER = {'pedi':{59,60},'em':{56,67},'og':{57},'ob':{58},'su':{66,67},'pm':{65,68},'uro':{56,63},'cs':{72},'derm':{56},'os':{56},'ent':{56},'ns':{56},'eye':{56},'rm':{56},'lm2':{71},'lm3':{71},'lm4':{71}}
# More specific links for questions where section alone is misleading.
MANUAL = {('em','36'):3953,('an','pdf-0340'):4328,('an','pdf-0342'):3950,('em','43'):None,
 ('pedi','642'):4078,('pedi','1126'):4087,('pm','495'):None,('su','560'):4328,('pm','516'):4270,
 ('ob','473'):4019,('ob','433'):4045,('ob','285'):4049,('ob','302'):4040,('og','227'):3997,
 ('ns','28'):3934,('su','364'):4316,('em','100'):3954,('em','102'):3954}
MANUAL.update({('eye','pdf-0176'):3940,('eye','pdf-0207'):3943, ('pm','808'):4290,
               **{('pedi',n):4063 for n in ['1088','1089']},
               **{('ob',n):4036 for n in ['59','60']},
               **{('an',f'pdf-{n:04d}'):4333 for n in range(195,199)},
               **{('lm2',n):4333 for n in ['pdf-0073','pdf-0074']}})
STOP.update('의적응증 안저검사 운동검사 간기능검사 소변검사 인대손상 악성종양 호흡기질환 갑상샘 항문 원인질환 종양의진단 신경학적검사'.split())
MANUAL.update({('cs','44'):4507, ('ns','50'):3933, ('ns','195'):3926, ('em','357'):4213,
               ('su','364-2'):3872,('su','560-2'):4311,('su','3'):4328,('su','4'):4214,
               ('pm','281'):4281,('uro','193'):3923,('an','pdf-0021'):4329,
               ('an','pdf-0101'):None,('an','pdf-0122'):None,('an','pdf-0220'):None,
               ('an','pdf-0290'):4199,('an','pdf-0338'):4499,('os','pdf-0206'):4341,
               ('os','pdf-0207'):4341,('eye','pdf-0291'):3943,('eye','pdf-0351'):3940,
               ('lm2','pdf-0007'):4260, ('ns','49-2'):3978, ('ob','427-2'):4045, ('ob','460-2'):4041})
def clean(s):
    return re.sub('[^a-z0-9가-힣]','',s.casefold().replace('갑상선','갑상샘').replace('전립선','전립샘').replace('지주막','거미막').replace('루프스','루푸스'))

def focused_terms(entries,synonyms):
    terms=collections.defaultdict(set)
    for key,e in entries.items():
        number=int(key.split('/')[1])
        if e['book']=='book-68' and number not in EXTRA:continue
        for raw in [e['title'],*synonyms.get(str(number),'').split('|'),*EXTRA.get(number,'').split('|')]:
            token=clean(raw)
            if len(token)>=2 and token not in STOP:terms[token].add(key)
        for h in e['headings']:
            for name in re.split(r'[(),/]',re.sub(r'^[\d. ㆍ]+','',h)):
                term=clean(name)
                if 4<=len(term)<=36 and HEADING_END.search(term) and term not in STOP and not term.startswith(('기타','주요','일반','흔한','특수','의적','의진','의치')):
                    terms[term].add(key)
    return {k:v for k,v in terms.items() if len(v)<=3}

def allowed(sid,e):
    if sid=='pm':return e['book'] in ('book-65','book-68')
    if e['book'] in ('book-65','book-68'):return sid in ('em','ob','og','lm2','lm3','lm4')
    if e['book'] in ('book-59','book-60'):return sid in ('pedi','os','su','ob','rm','ns','lm2','lm3','lm4','path','path_cheonan1','path_cheonan2','em')
    if e['book'] in ('book-57','book-58'):return sid in ('og','ob','pedi','path','path_cheonan1','path_cheonan2','lm2','lm3','lm4','su','em','uro')
    return True

def match_course(sid, q, answers, opening, negative):
    from tools.theory_clues import CLUES
    rules = [group for scope,group in CLUES.items() if sid in scope.split()]
    # Avoid distractors, especially "which statement is false?" options.
    for zone, value in [('correct', '' if negative else ' '.join(answers)),
                        ('stem', q['stem']), ('case', q.get('sharedCase',{}).get('text','')),
                        ('opening', opening[:170])]:
        text = clean(value)
        found = {number:word for rule in rules for number,terms in rule.items()
                 for word in terms.split('|') if word in text}
        if len(found)==1:
            number, word = next(iter(found.items()))
            return number, word, zone
        if found:return None
    return None

def extend(data,entries,synonyms,overrides,links,report,explanation):
    ids={int(k.split('/')[1]):k for k in entries}
    topics={(sid,sec):ids[t] for sid,m in SECTIONS.items() for t,names in m.items() for sec in names.split('|')}
    terms=focused_terms(entries,synonyms)
    prefixes=collections.defaultdict(list)
    for word in terms:prefixes[word[:2]].append(word)
    def matches(raw):
        z=clean(raw);result=collections.defaultdict(set)
        for pos in range(len(z)-1):
            for word in prefixes.get(z[pos:pos+2],()):
                if not z.startswith(word,pos):continue
                if word.isascii() and (len(word)<=5 or word.isalpha()) and not re.search(r'(?<![a-zA-Z])'+re.escape(word)+r'(?![a-zA-Z])',raw,re.I):continue
                if len(word)==2 and not re.search(r'(?<![가-힣])'+re.escape(word)+r'(?=$|[\W이가을를의과와는에로은])',raw):continue
                for target in terms[word]:result[target].add(word)
        return result
    extra={}
    for subject in data['subjects']:
        sid=subject['id'];dest=links.setdefault(sid,{});evidence=report.setdefault(sid,{})
        for q in subject['items']:
            n=q['no'];pair=(sid,n);old=dest.get(n);sec=topics.get((sid,q['section']))
            if pair in overrides:continue
            if pair in MANUAL:
                dest.pop(n,None);evidence.pop(n,None)
                if MANUAL[pair]:
                    t=ids[MANUAL[pair]];dest[n]=t;evidence[n]={'target':t,'title':entries[t]['title'],'review':'개별 문항의 질문과 정답 근거를 대조한 단원'}
                continue
            st=q['stem'];ans=[q['choices'][a-1] for a in q['answer']]
            negative=bool(re.search(r'아닌|아니한|아니하|옳지|틀린|잘못|거리가|맞지|적절하지|부적절|없[는나]|예외|않은|않는',st[-95:]))
            shared=q.get('sharedCase',{}).get('text','')
            txt=explanation(q)
            if q.get('sourceExplanationDisputed'):txt=' '.join(q.get('aiExplanation',{}).get('paragraphs',[]))
            opening=re.split(r'(?:오답|[②-⑳]\s*[:.)]|\n\s*[2-9][.)] )',txt[:600])[0]
            stem=matches(st);context=matches(shared);body=matches(opening)
            options=[matches(v) for v in ans] if not negative else []
            targets=set(stem)|set(context)|set(body)|set().union(*options)
            ranked=[];exact={}
            for t in targets:
                e=entries[t]
                if not allowed(sid,e):continue
                book=int(e['book'].replace('book-','')) if e['book']!='circulation' else 0
                weight=3 if book in PREFER.get(sid,set()) else -3 if book in (59,60) else 0
                if sid=='pedi' and book not in (59,60):weight-=2
                s=stem.get(t,set());b=body.get(t,set());c=context.get(t,set())
                a=set();named=[]
                for i,m in enumerate(options):
                    if t not in m:continue
                    a.update(m[t]);value=clean(ans[i])
                    if any(len(w)>=len(value)*.60 and len(value)-len(w)<=7 for w in m[t]):named.append(i)
                words=s|b|c|a;term=max(words,key=lambda x:(len(x),x))
                if len(term)<3 and not named and not (s and b):continue
                direct=any(re.search(re.escape(w)+r'(?:에대|에관|의|환자|시|치료|인경우|중|으로진단|관련|에서|예방|이다|이란|의심|로진단|은무엇|의원인)',clean(st)) for w in s)
                short=bool(s) and len(clean(st))<=52 and not re.search('병력|과거력|수년전|치료받던|복용중',clean(st))
                if len(term)<=3 and term.isascii() and not (named or s and b):continue
                has_focus=bool(b) and any(re.search(r'(?:진단|정답|의심질환|핵심|이문제는)'+re.escape(w)+r'|'+re.escape(w)+r'(?:입니다|으로진단|이므로|에해당|을의심|의전형|이의심|환자입니다)',clean(opening[:220])) for w in b)
                score=0
                if named:score=33
                elif direct:score=26
                elif s and (b or a) and (len(term)>=4 or short):score=22
                elif short and len(term)>=4:score=19
                elif a and b and len(term)>=4 and not negative:score=20
                elif c and b and len(term)>=4:score=19
                elif has_focus and not negative and len(term)>=4:score=19
                elif len(s)>=2 and len(term)>=4:score=19
                if not score:continue
                score+=weight+min(len(term),10)*.28+bool(b)+bool(s)+2*(sec==t)
                # Explicitly named correct concepts outrank a broad heading.
                if score>=19:
                    ranked.append((score,t,term,[k for k,v in [('correct',a),('stem',s),('case',c),('opening',b)] if v]))
                    for i in named:exact[i]=max(exact.get(i,(0,'')),(score,t))
            ranked.sort(reverse=True)
            top=ranked[0] if ranked else None
            if top and len(ranked)>1 and top[0]-ranked[1][0]<1 and not sec and not exact:top=None
            if top and top[0]>=30 and (not old or (sec!=old and 'correct' not in evidence[n].get('zones',[]))):
                which=top[1]
            elif old:which=old
            elif sec:which=sec
            elif top:which=top[1]
            else:
                clue=match_course(sid,q,ans,opening,negative)
                if not clue:continue
                number,term,zone=clue
                which=ids[number]
                top=(0,which,term,[zone])
            if old!=which:
                dest[n]=which
                ev={'target':which,'title':entries[which]['title']}
                if which==sec:ev.update(term=q['section'],zones=['section'])
                else:ev.update(term=top[2],zones=top[3])
                evidence[n]=ev
            if len(ans)>1:
                more=list(dict.fromkeys(t for _,t in sorted(exact.values(),reverse=True) if t!=which))
                if more:extra.setdefault(sid,{})[n]=more;evidence[n]['additional']=more
    return extra
