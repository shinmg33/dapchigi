// Source-checked repairs applied after import and before any published edits.
// Keep one implementation for study, administration, offline, CI and the worker.
(function(root, make) {
  'use strict';
  if(typeof module==='object' && module.exports)module.exports=make(require('./content-core.js'));
  else root.SCHReviewedBank=make(root.SCHContentCore);
})(globalThis, function(C){
  'use strict';
  // An entry is [import signature, replacement fields]. An edit is a single
  // [start, end, text] splice of the displayed explanation (UTF-16 offsets).
  const records={
    "an~pdf-0099":["1327-13rue6s",{"sourceTables":{},"sourceTableImages":{}}],
    "an~pdf-0119":["1788-fyxljf",{"sourceTables":{},"sourceTableImages":{}}],
    "cs~108":["1715-myh8vx",{"stem":"그림 2가 나타내는 수술에 대한 설명 중 옳은 것을 고르시오.","edit":[887,887,"\n\n출처: 서울아산병원, 분당서울대병원, 의학신문… (밖에 없었어요…)"]}],
    "cs~109":["1510-1vi5nft",{"stem":"51세 여자 환자가 3개월 전부터 하루 1-2회 정도의 39도의 고열과 전신 쇠약감이 있었고, 5일전부터 호흡곤란 (NYHA III)이 악화되어 내원하였다. 호흡곤란의 감별을 위해 BNP 시행하였고 281로 증가된 소견 보였다. 흉부 영상과 심초음파 소견은 그림 15와 같았다. 상기 질환에 대한 가장 적절한 지문을 고르시오.","edit":[635,635,"\n\n감염성 심내막염 (Infective Endocarditis)"]}],
    "derm~166":["1460-17wjf7s",{"sourceAnswerPages":[{"src":"assets/sources/derm/p0085.webp","page":85,"rect":[0,430.64,595.32,760],"size":[595.32,841.92]}],"edit":[697,728,""]}],
    "derm~20":["1097-126u0v2",{"answerFigures":[{"src":"assets/sources/derm/p0009.webp","page":9,"rect":[43,655,297,790],"size":[595.32,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/derm/p0009.webp","page":9,"rect":[0,588,595.32,810],"size":[595.32,841.92]}]}],
    "derm~20-2":["1077-16d7tks",{"answerFigures":[{"src":"assets/sources/derm/p0009.webp","page":9,"rect":[43,655,297,790],"size":[595.32,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/derm/p0009.webp","page":9,"rect":[0,588,595.32,810],"size":[595.32,841.92]}]}],
    "derm~20-3":["992-1o1oto9",{"answerFigures":[{"src":"assets/sources/derm/p0009.webp","page":9,"rect":[43,655,297,790],"size":[595.32,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/derm/p0009.webp","page":9,"rect":[0,588,595.32,810],"size":[595.32,841.92]}],"sourcePages":[{"src":"assets/sources/derm/p0009.webp","page":9,"rect":[0,478.28,595.32,583],"size":[595.32,841.92]}]}],
    "derm~228":["1861-l5bt74",{"sourceAnswerPages":[{"src":"assets/sources/derm/p0111.webp","page":111,"rect":[0,131.43,595.32,528],"size":[595.32,841.92]}],"edit":[878,920,""]}],
    "derm~313":["2847-19c78hg",{"sourceAnswerPages":[{"src":"assets/sources/derm/p0149.webp","page":149,"rect":[0,707.51,595.32,841.92],"size":[595.32,841.92]},{"src":"assets/sources/derm/p0150.webp","page":150,"rect":[0,0,595.32,841.92],"size":[595.32,841.92]},{"src":"assets/sources/derm/p0151.webp","page":151,"rect":[0,0,595.32,72],"size":[595.32,841.92]}],"recoveredExplanation":"답: 4\n베체트병..류마티스내과의 기억을 떠올려 봅시다..\n1. 정의\n만성, 재발성, 특발성, 전신적 염증질환\n2. 역학\n극동아시아에서 훨씬 흔하고 20-30대에 흔하다.\n3. 원인\n복합적인 원인. 다유전자 자가염증질환\n4. 증상\n1) 주증상으로 구강궤양이 가장 흔함(80%이상에서 최초로 발생, 90%이상에서 경험) 그 다음으로 외음부궤양(통증 동반), 피부증상(결절 홍반이\n제일 흔함)\n2) 눈 증상: 주증상에 포함. 40-60%에서 발생. 실명의 주요 원인. 젊은 남자에서 흔하고 더 심하다. 3년 이내에 발생하고 극심한 안와부 통증과\n눈부심🡪포도막염, 결막염 발생.\n3) 부증상: 관절 증상(관절 증상은 약 50%의 환자에서 관절염 또는 관절통의 양상. 대개 1 ∼2개의 큰 관절에), 소화기 궤양(주로 회맹부에 국한된\n소수의 크고 둥근 혹은 난원형의 깊은 궤양), 혈관증상(여자에 흔하고 하지의 혈전정맥염 동반), CNS(가장 심하고 대부분에서 뇌간을 포함하는\n대뇌 피질 침범)\n5. 병리조직 소견\n동, 정맥을 포함한 모든 크기의 혈관 침범\n6. 진단 진단적 가치있는 검사가 없어 임상적 증상으로 진단!\n이상과민 반응검사(pathergy test, needle puncture test)는\n다른 말로 피부의 자극성 항진 검사 라고도 하며 환자의 팔 안쪽에 생리식염수를\n주사하고 48시간후에 주사부위에 농포의 형성을 관찰하는 방법(그림 20-6)으로\n일단 나타나면 진단에 큰 도움이 되나, 베체트병에 특이하지 않으며 검사\n양성률이 국내에서는 매우 낮다.\n7. 치료\n류마티스내과에서 쓰는 약은 다 쓴다고만 생각하세요. NSAID, Steroid, MTX, IFN, Cyclosporine….\n8. 예후는 7판에선 빠졌습니다.\n남성 환자가 HLA-B51 양성인 경우 전신증상(중추신경계침범, 대동맥, 정맥질환 혹은 위장관천공 등)이 일찍 발생해서 예후가 나쁘다.","edit":[933,966,""]}],
    "em~171":["701-1f7lc",{"sourceAnswerPages":[{"src":"assets/sources/em/p0079.webp","page":79,"rect":[0,410.78,595,842],"size":[595,842]}],"edit":[153,158,""]}],
    "em~213":["829-584xj5",{"sourceAnswerPages":[{"src":"assets/sources/em/p0097.webp","page":97,"rect":[0,90.38,595,842],"size":[595,842]}],"edit":[145,162,""]}],
    "em~244":["729-1sq5p70",{"sourceAnswerPages":[{"src":"assets/sources/em/p0110.webp","page":110,"rect":[0,509.66,595,842],"size":[595,842]}],"edit":[152,171,""]}],
    "em~38":["779-1b67ki3",{"sourceAnswerPages":[{"src":"assets/sources/em/p0014.webp","page":14,"rect":[0,438.38,595,842],"size":[595,842]}],"edit":[126,136,""]}],
    "em~412":["580-eip1gn",{"sourceAnswerPages":[{"src":"assets/sources/em/p0196.webp","page":196,"rect":[0,206.3,595,842],"size":[595,842]}],"edit":[55,65,""]}],
    "em~417":["787-8atn5n",{"answer":[],"answerText":"","answerResolution":{"note":"원문 201쪽은 ①과 ⑤를 모두 후보로 기록했고 CT 원본은 복원되지 않았습니다. 단일 정답을 확정하기 어려워 자동 채점을 보류합니다."}}],
    "em~479":["850-cnpatu",{"sourceAnswerPages":[{"src":"assets/sources/em/p0233.webp","page":233,"rect":[0,477.74,595,550],"size":[595,842]}],"edit":[212,223,""]}],
    "em~51":["653-1wtjopg",{"sourceAnswerPages":[{"src":"assets/sources/em/p0021.webp","page":21,"rect":[0,479.9,595,842],"size":[595,842]}],"edit":[97,109,""]}],
    "em~525":["664-1x70ljf",{"answer":[],"answerText":"","answerResolution":{"note":"원문 258쪽은 ①과 ②를 모두 후보로 기록했습니다. 영상 없이 복원자의 기억만 남아 있습니다. 단일 정답을 확정하기 어려워 자동 채점을 보류합니다."},"stem":"85세 여자가 화장실에서 미끄러지는 낙상을 당해 응급실에 내원하였다. 골절 부위는?","questionNotice":"골반 X선 사진이 복원되지 않았습니다. 복원자가 기억한 소견은 해설에서 확인하세요.","edit":[151,151,"\n\n복원자 기억: 두덩결합이 어긋나고 우측 대퇴 전자간 골절이 있는 골반 X선, 원본 영상 미복원"]}],
    "em~547":["1742-p0613d",{"answer":[],"answerText":"","answerResolution":{"note":"원문 268쪽은 ③ 또는 ④로 기록했습니다. 해설에서도 복원된 조건에 따라 분류가 달라진다고 설명합니다. 단일 정답을 확정하기 어려워 자동 채점을 보류합니다."}}],
    "eye~pdf-0149":["215-1kvmd34",{"stem":"다음은 각막을 생체염색한 사진이다. (사진없음)\n1. 초록색으로 염색된 사진에서 1)사용된 시약과 2)염색된 조직을 기술하시오.\n2. 붉게 염색된 사진에서 1)사용된 시약과 2)염색된 조직을 기술하시오","choices":[],"shortAnswer":true,"manualReview":true,"flag":false}],
    "lm4~pdf-0129":["743-1sicng",{"answerFigures":[{"src":"assets/sources/lm4/p0071.webp","page":71,"rect":[46,982,441,1052],"size":[744,1052]}]}],
    "ns~109":["1110-12x51bq",{"sourceTables":{}}],
    "ns~121":["736-1wllmtq",{"edit":[395,404,""]}],
    "ns~122":["1475-b2ofqz",{"edit":[96,106,""]}],
    "ns~123":["717-gjja6e",{"edit":[147,159,""]}],
    "ns~124":["781-1ffat2r",{"edit":[211,220,""]}],
    "ns~139":["1102-14qj3ao",{"edit":[453,462,""]}],
    "ns~148":["763-1enj7c4",{"edit":[6,18,""]}],
    "ns~149":["785-tmorh1",{"edit":[82,91,""]}],
    "ns~150":["1158-h6qpyh",{"edit":[305,314,""]}],
    "ns~158":["1022-3v4zl6",{"edit":[0,10,""]}],
    "ns~170":["1020-6045lp",{"edit":[331,341,""]}],
    "ns~181":["495-q9mfvg",{"edit":[35,45,""]}],
    "ns~19":["941-v7vt05",{"edit":[326,335,""]}],
    "ns~194":["1112-1vqz6kn",{"edit":[0,10,""]}],
    "ns~195":["2202-ismf5p",{"edit":[21,31,""]}],
    "ns~196":["1555-1bstrl7",{"edit":[0,10,""]}],
    "ns~208-2":["780-15dffmx",{"source":"2019 3학년 신경외과학 / 19번 · 2018 3학년 신경외과학 / 18번","header":"2019 3학년 신경외과학 / 19번 · 2018 3학년 신경외과학 / 18번","examTags":[{"year":2019,"grade":"3","number":"19"},{"year":2018,"grade":"3","number":"18"}],"years":[2019,2018]}],
    "ns~209":["1389-nrtnqc",{"edit":[6,16,""]}],
    "ns~233":["771-1lvc2vq",{"edit":[189,198,""]}],
    "ns~244":["930-qib0ii",{"edit":[6,18,""]}],
    "ns~245":["656-1b72nru",{"edit":[120,129,""]}],
    "ns~247":["550-5tll93",{"edit":[3,12,""]}],
    "ns~248":["1625-1eh1ul8",{"edit":[672,681,""]}],
    "ns~25":["638-83ft5g",{"edit":[6,18,""]}],
    "ns~264":["985-1yywzih",{"edit":[428,438,""]}],
    "ns~27":["701-3mse3a",{"edit":[6,19,""]}],
    "ns~270":["979-1iuv2pe",{"edit":[108,117,""]}],
    "ns~275":["1217-1l8egdq",{"edit":[428,437,""]}],
    "ns~279":["1230-6m62dr",{"edit":[628,638,""]}],
    "ns~28":["1272-1rg6qh8",{"edit":[0,10,""]}],
    "ns~286":["783-1pf7qd",{"edit":[255,265,""]}],
    "ns~287":["820-l75rf0",{"edit":[225,234,""]}],
    "ns~3":["687-1f61r9l",{"edit":[110,120,""]}],
    "ns~312":["468-137odv2",{"sourceAnswerPages":[{"src":"assets/sources/ns/p0158.webp","page":158,"rect":[0,236.2,596,258],"size":[596,842]}],"choices":["양측 하지의 운동기능 장애","양측 하지의 감각기능 장애","대소변 장애","참을 수 없는 방사통","성기능 장애"],"questionNotice":"원문에 요추 MRI 사진이 남아 있지 않습니다.","edit":[5,12,""]}],
    "ns~321":["757-15a1zry",{"stem":"62세 남자가 수년간 지속된 허리 통증과 최근 1년간 악화되고 있는 좌측 하지 방사통을 주소로 내원하였다. 시행한 요추부 CT상 척추전방전위증이 진단되었다. (그림7). 척추전방전위증의 분류 중 어디에 해당되는가?","choices":["선천성","협부형","퇴행성","외상성","병적형"]}],
    "ns~323":["1232-6baubd",{"edit":[351,360,""]}],
    "ns~327":["1023-ytfnpn",{"edit":[212,221,""]}],
    "ns~331":["1092-1stvq8z",{"edit":[6,18,""]}],
    "ns~34":["681-m9mqz8",{"edit":[111,120,""]}],
    "ns~340":["1070-1skas9y",{"edit":[6,18,""]}],
    "ns~342":["650-1j350iw",{"edit":[77,86,""]}],
    "ns~343":["886-1ahjyxc",{"edit":[242,251,""]}],
    "ns~344":["783-10ll02x",{"choices":["급성 경막하 혈종","경막외 혈종","경막하 수종","만성 경막하 혈종","외상성 지주막하출혈"],"edit":[114,122,"\n(발문이 정확하게 기억나진 않지만 머리에 외상 입은 과거력 있고, 초승달 모양chronic SDH CT 사진 주고 진단 물어보는 문제였습니다)"]}],
    "ns~381":["1015-1aivkkm",{"edit":[294,304,""]}],
    "ns~382":["2114-1a6xotb",{"edit":[615,624,""]}],
    "ns~383":["1274-1ucb268",{"edit":[294,304,""]}],
    "ns~4":["786-1dwyr05",{"edit":[270,280,""]}],
    "ns~402":["650-16e3pc4",{"images_a":[]}],
    "ns~406":["1023-1dxpb8b",{"edit":[5,14,""]}],
    "ns~417":["641-11qacgc",{"edit":[130,140,""]}],
    "ns~418":["596-1dm18gf",{"edit":[85,94,""]}],
    "ns~419":["743-17ezqqo",{"edit":[150,159,""]}],
    "ns~420":["1032-1hmj7kl",{"edit":[611,620,""]}],
    "ns~422":["954-1ocpdha",{"edit":[509,518,""]}],
    "ns~425":["2106-287l72",{"edit":[371,773,"\n답 : 1 (23년도 신경외과학 본4 20번 문제와 동일)\n군발두통 급성기 치료\n1)100% 산소-15~20분 정도 facial mask, 급성기 치료의 표준요법\n2)앉아서 손을 무릎 위에 얹고 바닥을 내려보는자세- 정맥 순환을 촉진\n3)triptan 계 약물- 수마트립탄 피하주사 통증시간을 10-15분으로 줄임\n100% 산소와 트립탄 모두 군발두통의 급성기에서 사용할 수 있는 약물이지만, 트립탄의 경우 혈관을 수축시키기 때문에 협심증이나 심근경색, 뇌졸중 위험이 있는 경우 사용이 제한되며 하루에 사용 횟수도 2회로 정해져있습니다. 문제가 정확히 복원되지 않아 확실하진 않지만, 보편적으로 말하는 군발두통의 급성기 치료라면 트립탄보다는 100% 산소가 더 적절할 것 같습니다."]}],
    "ns~425-2":["919-5bp1n5",{"edit":[509,518,""]}],
    "ns~426":["810-2yav7i",{"edit":[381,391,""]}],
    "ns~431-2":["711-149ojz8",{"edit":[181,190,""]}],
    "ns~434":["535-1i75dki",{"edit":[45,55,""]}],
    "ns~436":["1143-i8c2hu",{"edit":[660,670,""]}],
    "ns~438":["1324-qeczzv",{"edit":[727,736,""]}],
    "ns~439":["719-18sotfi",{"edit":[229,238,""]}],
    "ns~448":["903-1b6sefo",{"edit":[342,351,""]}],
    "ns~453":["779-144qadg",{"edit":[320,330,""]}],
    "ns~454":["1178-15aw35i",{"edit":[449,458,""]}],
    "ns~457":["727-1ekz9qa",{"answerFigures":[{"src":"assets/sources/ns26g4/p0002.webp","page":2,"rect":[53,50,514,243],"size":[595,841]}]}],
    "ns~5":["793-1aayxn2",{"edit":[263,272,""]}],
    "ns~57":["1301-1qw3yf9",{"stem":"전두부 방출 징후(frontal lobe releasing phenomenon)는 정상적으로는 나타나기 어려우나, 전두엽 또는 전두연합영역의 병변을 초래하는 미만성 피질환이나 기질성 치매, 다발성 뇌경색, 뇌종양, 수두증, 뇌손상 및 퇴행성 뇌병변에서 관찰된다. 다음 중 틀린 것은?","choices":["주둥이 반사(Snout reflex): 환자의 입술 주위를 해머로 가볍게 두드리면 쩝쩝거리며 입맛을 다시고 혀를 낼름거린다.","파악 반사(Grasp reflex): 손바닥을 자극하면 비정상적으로 빠르게 쥐려고 하며 손가락을 빼려고 하면 움켜쥐는 힘이 강해진다.","빨기 반사(Sucking reflex): 설입자를 입술 외측에서 내측으로 긁으면 입술을 오므리거나 연하 운동을 보이는 것을 말한다.","미간 반사(Glabellar reflex): 미간 사이를 손가락으로 가볍게 계속 두드리면 눈을 계속 깜빡거린다.","손바닥-턱 반사(Palmomental reflex): 손의 무지구부(thenar position)을 자극하면 동측의 턱끝근(mentalis)과 구륜근(orbicularis oris)이 수축하여 턱 주위에 주름이 생기거나 입의 가장자리가 움직인다."]}],
    "ns~6":["738-1577xp",{"edit":[0,10,""]}],
    "ns~62":["676-1rt8unf",{"edit":[121,131,""]}],
    "ns~63":["984-mzcxfr",{"edit":[6,18,""]}],
    "ns~64":["892-1xqq9ok",{"edit":[239,248,""]}],
    "ns~65":["1124-8usewh",{"edit":[246,255,""]}],
    "ns~69":["954-9azq30",{"edit":[527,536,""]}],
    "ns~70":["932-kdbpr3",{"edit":[330,339,""]}],
    "ns~72":["856-1aq92c5",{"edit":[0,10,""]}],
    "ns~73":["1279-i72sux",{"edit":[0,10,""]}],
    "ns~80":["921-1yeqo4p",{"edit":[240,252,""]}],
    "ns~81":["1182-1b5lqn7",{"edit":[454,466,""]}],
    "ns~90":["942-9xej8x",{"stem":"쓰러져 있는 67세 남자를 이웃이 발견하여 응급실로 데리고 왔다. 15년 전부터 당뇨병과 고혈압으로 약을 복용하고 있었다고 한다. 의식은 정상이고 정상적인 대화는 가능하였다. 동공수축과 눈떨림은 없었다. 왼쪽 얼굴, 왼쪽 팔과 다리에 마비가 관찰되었으나 감각 이상은 없었다. 뇌 컴퓨터 단층촬영 사진이다 (그림 1). 내원 당시 생징후는 다음과 같다.\n혈압 176/110mmHg\n맥박 85회/분\n호흡 15회/분\n체온 36.3’C\n적절한 진단은?","choices":["뇌내출혈","거미막밑출혈","경질막밑출혈","경질막바깥출혈","목동맥해면굴샛길"]}],
    "ob~149":["1313-hrbdx1",{"sourcePages":[{"src":"assets/sources/ob/p0074.webp","page":74,"rect":[0,30,595.32,317],"size":[595.32,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/ob/p0074.webp","page":74,"rect":[0,317,595.32,404],"size":[595.32,841.92]}],"edit":[51,326,"를 확인할 수는 없지만 Late deceleration에 해당하는 그래프에 해당한다고 보는 것이 합당한 것 같습니다. 이는 hypoxia로 인해서 일어나는 것이며 처치는 우선 옥시토신 투여를 중단하고 left lateral decubitus 자세를 취하고 수액 공급, 산소 공급입니다. 본 케이스에서는 양수도 거의 보이지 않고, 자세 변경과 산소 공급에도 호전되지 않기 때문에 제왕 절개술로 분만하는 것이 적합합"]}],
    "ob~154":["814-1nq1frk",{"images_a":[],"answerFigures":[{"src":"assets/sources/ob/p0078.webp","page":78,"rect":[45,35,247,191],"size":[595.32,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/ob/p0077.webp","page":77,"rect":[0,704.99,595.32,841.92],"size":[595.32,841.92]},{"src":"assets/sources/ob/p0078.webp","page":78,"rect":[0,32,595.32,197],"size":[595.32,841.92]}]}],
    "ob~161":["1056-fno00w",{"edit":[202,212,""]}],
    "ob~450":["1177-e1h22t",{"stem":"28세, G1P0 여성이 임신 18주 산전 진료 중 시행한 소변검사에서 이상소견이 발견되었다. 환자는 배뇨통, 빈뇨, 옆구리통증 등 증상이 전혀 없으며, 활력징후도 정상이다. 소변검사 결과는 다음과 같다. / RBC : 0-1/HPF / WBC : 4/HFP / Nitrite : 양성 / 이후 소변 배양을 시행하였다. 배양 결과가 나오기 전, 가장 적절한 경험적 치료제는 무엇인가?"}],
    "ob~86":["806-l77fw4",{"stem":"29세 여성이 임신을 준비 중이다. 환자는 수년간 매일 술을 마셔왔으며, 현재도 음주를 중단하지 못하고 있다. 이 환자에게 상담 시 가장 올바른 내용은 무엇인가?","edit":[136,136,"\n\n임신 전·중 음주"]}],
    "og~160":["1427-jzoxdt",{"source":"2026 4학년 산부인과학 / 번호 미상 · 2022 2학년 여성생식의학 / 29번","header":"**[2026 4학년 산부인과학 / 번호 미상 · 2022 2학년 여성생식의학 / 29번] 정답: ⑤ (vulvar condyloma있는 여성에게서 정상분만한 태아에서 laryngeal papillomatosis의 발병률이 높다.)**"}],
    "og~191":["675-11eov19",{"stem":"26세 여성, 생리 전 발생하는 투명한 질 분비물로 내원함. pH 정상이며 냄새 없고 가려움증 없음. 끈적하고 늘어나는(spinnbarkeit) 양상임. 추정 진단은?","choices":["세균성 질염","칸디다 질염","자궁내막증","(원문 공란)","생리적 질분비물"],"answer":[5],"answerText":"5","manualReview":false,"flag":false}],
    "og~22":["900-1nyxexe",{"stem":"36세 여자 응급 파넨슈틸 절개법을 통한 제왕절개술 다음 날 심한 복통 호소 하며 응급실 내원 . 100/70 -90-20-37.5 절개부위부터 배꼽까지 반상출혈 있음. 골반초음파에서 복강, 자궁 내 액체, 덩이 (-) 복부초음파에서 절개부위부터 배꼽 사이에 10cm크기의 근막 밑 덩이가 확인됨\n손상된 혈관은?","choices":["uterine a.","umbilical a.","(원문 공란)","(원문 공란)","Inf. Epigastric a."],"answer":[5],"answerText":"5","manualReview":false,"flag":false}],
    "og~330":["458-o1zkg4",{"stem":"37세 여자가 pap smear에서 HSIL 결과가 나와 병원에 왔다. 다음 단계로 시행할 검사는 무엇인가?","choices":["골반초음파","질확대경하 조준생검","환상투열절제술","골반자기공명영상","3개월 후 추적 관찰"],"answer":[2],"answerText":"2","manualReview":false,"flag":false}],
    "og~34":["668-1kwa8gn",{"stem":"11세 여아가 1주 전부터 질출혈 있어 내원 태너 1단계 초경 전 외음부 발적 질입구 압통, 처녀막은 관찰되지 않았다. 가장 가능성 높은 것은?\n(사진 복원 안됨)","choices":["질내이물","음순 유착","외음부?","초경 전 질분비물","폰빌레브란트병"]}],
    "og~431":["919-1v5p7xa",{"stem":"자궁내막암의 위험요인(들)을 모두 고르시오.\n가. 흡연    나. 고혈압     다. 갑상선 질환     라. 이른 초경","choices":["가, 나, 다","가, 다","나, 라","라","가, 나, 다, 라"],"answer":[4],"answerText":"4","manualReview":false,"flag":false}],
    "og~484":["994-1b2za7r",{"choices":["복합 경구피임약","GnRH agonist","복강경 진찰 후 병변 제거","질폐쇄부위 절개와 배농","경과관찰"],"answer":[4],"answerText":"4","manualReview":false,"flag":false,"edit":[74,139,""]}],
    "og~531":["720-n1tk5s",{"source":"2026 4학년 산부인과학 / 번호 미상 (주제만 복원) · 2020 2학년 여성생식의학 본시 / 21번","header":"**[2026 4학년 산부인과학 / 번호 미상 (주제만 복원) · 2020 2학년 여성생식의학 본시 / 21번] 정답: ④ (처녀막막힘증)**"}],
    "og~554":["808-1mdxtqk",{"stem":"36세 미혼 여성이 난자동결(oocyte cryopreservation)을 원해 산부인과에 내원하였다. 환자는 아직 결혼하지 않았으나, 향후 임신 가능성을 위해 보존하고 싶다고 한다. 현재 월경은 규칙적이며, 호르몬 검사에서 AMH는 3.0ng/mL로 정상 범위이다. 이 환자에게 난자동결에 대해 설명할 때 가장 적절한 것은 무엇인가?","edit":[122,122,"\n\n미혼 여성, 난자동결 상담, AMH 정상"]}],
    "og~561":["652-1uo5guy",{"answer":[4],"answerText":"4","edit":[37,38,"난"]}],
    "og~588":["732-10posxg",{"stem":"37세 여성이 피임을 위해 경구 피임약(Combined oral contraceptives, COC) 처방을 원해 산부인과에 내원하였다. 처방전 확인 해야할 사항은 무엇인가?","edit":[108,108,"\n\n경구피임약(CombinedOCP)처방전확인사항"]}],
    "og~613":["790-ngfpid",{"stem":"24세 산과력 0-0-3-0인 여자가 임신을 원하여 병원에 왔다. 이전 임신은 모두 초기에 자연유산되었다고 한다. 골반검사에서 자궁목은 정상모양이다. 자궁난관 조영술과 MRI 사진이다. 진단은?"}],
    "og~616":["1245-14dryoq",{"stem":"20세 여자가 월경이 없다며 병원에 왔다. 초경은 없었고, 유방 발달은 태너(Tanner)IV기, 음모 발달은 태너 I기였다. 골반 초음파 검사에서 자궁은 보이지 않고, 질 길이는 4cm이다. 혈액검사 결과는 다음과 같다. / 난포자극 호르몬 35mIU/mL (참고치, 3.0~20.0) / 에스트라디올 15pg/mL (참고치, 20~145) / 염색체 핵형은 46,XY였으나 환자의 성정체성은 여성이다. 이 환자의 우선 치료로 올바른 것은?"}],
    "og~617":["1065-16k6ect",{"stem":"24세 산과력 0-0-1-0인 여자가 6개월 전부터 월경이 없어서 병원에 왔다. 12세에 초경이 있었고, 그 이후 매달 규칙적으로 월경이 있었다. 골반초음파 검사에서 자궁과 양쪽 난소는 정상이다. 검사 결과는 다음과 같다. 적절한 검사는? / [혈액] / 갑상샘자극호르몬 3.2mIU/mL (참고치, 0.34~ 4.25) / 프로락틴 20ng/mL (참고치, 1.9~25) / 황체형성호르몬 40mIU/mL (참고치, 3.0~20) / ※ 복원 과정에서 난포자극호르몬(FSH) 수치가 누락됨 / 에스트라디올 <5pg/mL (참고치, 20~145) / [소변] / 임신반응검사 음성"}],
    "og~618":["848-ukxqil",{"stem":"15세 여자가 월경이 없다며 병원에 왔다. 초경은 없었고, 유방 발달은 태너 I기, 음모 발달은 IV기에 해당했다. 골반 초음파 검사에서 자궁은 있지만 크기가 작고, 질 길이는 7cm이다. 혈액검사 결과는 다음과 같다. 가장 적절한 처치는? / 난포자극호르몬 68mIU/mL (참고치, 3.0~20.0) / 에스트라디올 26pg/mL (참고치, 20~145) / 염색체 핵형 45,X/46,XY)"}],
    "og~678":["736-13z5vo8",{"stem":"63세 여자가 1개월 전부터 질출혈이 계속되어 병원에 왔다. 골반검사에서 자궁목과 질은 위축되어 있고 덩이는 만져지지 않는다. 골반초음파에서 자궁내막은 두께가 10mm이다. 처치는?"}],
    "og~714":["867-1fefcr7",{"stem":"75세 산과력 5-0-1-5인 여자가 소변이 자주 마렵고 요의를 못참겠다고 병원에 왔다. 골반검사와 골반 초음파 검사에서 자궁과 부속기는 정상이다. Solifenacin succinate 5mg 매일 복용 후 증상이 호전되었다. 향후 환자의 치료에 대해 올바른 것은?"}],
    "og~736":["1232-s72lsi",{"stem":"F/54, vaginal bleeding 을 호소하는 환자의 혈액 검사 및 MRI 소견이다. 진단은? / SCC Ag : 7.43ng/ml, CA-125 pg/mL, WBC: 6.98/L, RBC 4.2 UL, Estradiol 9.2pg/mL"}],
    "os~pdf-0205":["803-1ox8a7d",{"sourceTables":{},"sourceTableImages":{}}],
    "path~60":["3324-153n4gw",{"stem":"Total colectomy를 시행 받은 26세 남자이다. 다음 중 어떤 gene의 mutation이 있을 확률이 가장 높은가? (사진-복원X)","choices":["KRAS","MLH1","APC","p53","NOD2"],"images_a":["assets/img/path/p0060_1.webp","assets/img/path/p0060_3.webp","assets/img/path/p0060_4.webp"],"sourceAnswerPages":[{"src":"assets/sources/path/p0060.webp","page":60,"rect":[0,610.2,595.32,841.92],"size":[595.32,841.92]},{"src":"assets/sources/path/p0061.webp","page":61,"rect":[0,0,595.32,414],"size":[595.32,841.92]}],"answer":[3],"answerText":"3","manualReview":false,"flag":false,"edit":[91,1500,""]}],
    "pedi~1319":["674-1ffyc9t",{"sourceAnswerPages":[{"src":"assets/sources/pedi/p0665.webp","page":665,"rect":[0,142.22,595.44,357],"size":[595.44,841.92]}],"edit":[62,62,"\n3학년 소아청소년과학 본시 17-77, 18-95 사진을 가져왔습니다."]}],
    "pedi~1355":["1305-in3g12",{"answer":[],"answerText":"","answerResolution":{"note":"원문 685쪽은 ③ 또는 ④로 기록했습니다. 복원된 지문에는 구조자 수가 명시되지 않았습니다. 단일 정답을 확정하기 어려워 자동 채점을 보류합니다."}}],
    "pedi~197":["645-3q6d6y",{"answerFragment":true,"sourcePages":[{"src":"assets/sources/pedi/p0111.webp","page":111,"rect":[0,31.82,595.44,152.54],"size":[595.44,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/pedi/p0111.webp","page":111,"rect":[0,152.54,595.44,243.26],"size":[595.44,841.92]}]}],
    "pedi~506":["1225-wyl6lk",{"choices":["감염홍반","홍역","수두","성홍열","수족구병","감염단핵구증","돌발진","가와사키병"],"answer":[4],"answerText":"4","edit":[4,14,""]}],
    "pedi~507":["673-vwsoz9",{"choices":["가와사끼병","성홍열","리스테리아증","감염 단핵구증","인두결막열","포도상구균성 열상 피부 증후군","홍역","돌발진"]}],
    "pedi~561":["666-1lw52wj",{"sourceAnswerPages":[{"src":"assets/sources/pedi/p0302.webp","page":302,"rect":[0,519.5,595.44,580],"size":[595.44,841.92]}],"edit":[169,180,""]}],
    "pedi~702":["899-c7vij2",{"edit":[201,207,""]}],
    "pedi~811":["946-gsbogt",{"edit":[8,21,""]}],
    "pedi~823":["1487-5ibxyi",{"questionFigureRegions":[{"src":"assets/sources/pedi/p0430.webp","page":430,"rect":[34.63,61.99,167.84,192.65],"size":[595.44,841.92]}]}],
    "pedi~890":["2313-hgwtxb",{"stem":"[원문 예상 복원]\n14세 여자가 자주 피곤하여 병원에 왔다. 월경과다증이 있으며 자주 배가 아팠다고 하였다. 결막은 창백하였고, 목에 덩이, 간과 지라는 만져지지 않았으나 배꼽 아래 누름 통증이 있었다. 혈액검사에서 혈색소 8.0 g/dL, 적혈구용적률 24%, 백혈구와 혈소판은 정상이었고, 말초혈액펴바름검사에서 저염색성의 작은 적혈구, 다양한 크기와 모양의 적혈구, 정상 백혈구가 관찰되었다. 추가 검사 없이 경구 철분제를 투여하였고, 이후 증상이 호전되며 혈색소가 8.5 g/dL로 상승하였다. 다음으로 옳은 것은?","choices":["쿰즈 검사","골수 검사","혈색소 전기영동","삼투압 취약성 검사","(추가 검사 없이) 철결핍빈혈로 확진"],"manualReview":true,"sourcePages":[{"src":"assets/sources/pedi/p0460.webp","page":460,"rect":[0,47.18,595.44,379.82],"size":[595.44,841.92]},{"src":"assets/sources/pedi/p0461.webp","page":461,"rect":[0,86,595.44,240],"size":[595.44,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/pedi/p0460.webp","page":460,"rect":[0,379.82,595.44,841.92],"size":[595.44,841.92]},{"src":"assets/sources/pedi/p0461.webp","page":461,"rect":[0,30,595.44,78],"size":[595.44,841.92]},{"src":"assets/sources/pedi/p0461.webp","page":461,"rect":[0,241,595.44,301],"size":[595.44,841.92]}],"edit":[1103,1460,"\n[예상 복원 풀이]"]}],
    "pedi~935":["535-f4ldoe",{"sourceAnswerPages":[{"src":"assets/sources/pedi/p0482.webp","page":482,"rect":[0,362.06,595.44,399],"size":[595.44,841.92]}],"edit":[59,74,""]}],
    "pm~122":["632-nxvkyf",{"sourceAnswerPages":[{"src":"assets/sources/pm/p0057.webp","page":57,"rect":[0,419,594.75,455],"size":[594.75,842.25]}],"originalQuestionText":"직접전파에 해당하는 것은?\n① 오염된 음식을 먹고 세균성 이질에 감염된 경우\n② 말라리아 모기에게 물려서 말라리아에 감염된 경우\n③ 인플루엔자 환자의 기침 시 비말에 의해 감염된 경우\n➃ HIV 감염자가 사용한 면도기를 사용하다 감염된 경우\n⑤ 분변에 오염된 지하수를 통해 노로 바이러스에 감염된 경우","sourcePages":[{"src":"assets/sources/pm/p0057.webp","page":57,"rect":[0,289.05,594.75,419],"size":[594.75,842.25]}],"edit":[0,18,"위 해설 참고.\n답: 3"]}],
    "pm~300":["926-ce60b",{"sourceAnswerPages":[{"src":"assets/sources/pm/p0137.webp","page":137,"rect":[0,696.67,596.25,842.25],"size":[596.25,842.25]}],"edit":[224,236,""]}],
    "pm~411":["644-vsbcf6",{"sourceAnswerPages":[{"src":"assets/sources/pm/p0181.webp","page":181,"rect":[0,677.14,594.75,842.25],"size":[594.75,842.25]}],"edit":[46,66,""]}],
    "pm~442":["581-12m0wud",{"sourceAnswerPages":[{"src":"assets/sources/pm/p0191.webp","page":191,"rect":[0,571.3,594.75,607],"size":[594.75,842.25]}],"edit":[42,52,""]}],
    "pm~476":["632-1bsgwdz",{"sourceAnswerPages":[{"src":"assets/sources/pm/p0202.webp","page":202,"rect":[0,69.85,594.75,148],"size":[594.75,842.25]}],"edit":[139,151,""]}],
    "pm~554":["942-1angnoj",{"sourceAnswerPages":[{"src":"assets/sources/pm/p0227.webp","page":227,"rect":[0,572.05,594.75,842.25],"size":[594.75,842.25]}],"edit":[350,361,""]}],
    "pm~707":["752-iddnbp",{"sourceAnswerPages":[{"src":"assets/sources/pm-03/p0014.webp","page":14,"rect":[0,695.91,595.32,751],"size":[595.32,841.92]}],"edit":[84,132,""]}],
    "pm~769":["1107-18reagw",{"recoveredExplanation":"","sourceAnswerPages":[{"src":"assets/sources/pm-06/p0003.webp","page":3,"rect":[0,674.51,595.32,841.92],"size":[595.32,841.92]},{"src":"assets/sources/pm-06/p0004.webp","page":4,"rect":[0,0,595.32,328],"size":[595.32,841.92]}],"edit":[10,470,"X축은 1-특이도, Y축은 특이도 입니다.\nROC 곡선에서 AUC(area under the curve)가 클수록 유용한 검사법입니다."]}],
    "pm~773":["2806-tmtzbx",{"recoveredExplanation":"","sourceAnswerPages":[{"src":"assets/sources/pm-06/p0006.webp","page":6,"rect":[0,289.26,595.32,463],"size":[595.32,841.92]}],"edit":[503,1342,""]}],
    "pm~776":["1410-1qs15z",{"recoveredExplanation":"","sourceAnswerPages":[{"src":"assets/sources/pm-06/p0008.webp","page":8,"rect":[0,483.08,595.32,547],"size":[595.32,841.92]}],"edit":[214,699,""]}],
    "pm~783":["1321-c7mk9y",{"recoveredExplanation":"","sourceAnswerPages":[{"src":"assets/sources/pm-06/p0011.webp","page":11,"rect":[0,323.94,595.32,415],"size":[595.32,841.92]}],"edit":[273,566,""]}],
    "pm~786":["1233-sr1hd3",{"recoveredExplanation":"","sourceAnswerPages":[{"src":"assets/sources/pm-06/p0012.webp","page":12,"rect":[0,488.12,595.32,841.92],"size":[595.32,841.92]},{"src":"assets/sources/pm-06/p0013.webp","page":13,"rect":[0,0,595.32,175],"size":[595.32,841.92]}],"edit":[128,341,"① 교통의 발달과 교역의 증대 -> 3에 해당\n② 처녀지의 벌목과 개발 -> 6에 해당\n③ 항생제의 오남용 -> 7에 해당\n④ 지구온난화 등 환경의 변화 -> 5에 해당\n사실 5번이 너무 말도 안 되는 이야기입니다."]}],
    "pm~790":["868-1fvnjoj",{"recoveredExplanation":"","sourceAnswerPages":[{"src":"assets/sources/pm-06/p0015.webp","page":15,"rect":[0,152.91,595.32,230],"size":[595.32,841.92]}],"edit":[224,282,""]}],
    "pm~869":["2177-u85093",{"recoveredExplanation":"","sourceAnswerPages":[{"src":"assets/sources/pm-10/p0001.webp","page":1,"rect":[0,617,595.32,775],"size":[595.32,841.92]}],"sourceTables":{},"sourcePages":[{"src":"assets/sources/pm-10/p0001.webp","page":1,"rect":[0,603.35,595.32,617],"size":[595.32,841.92]}],"edit":[0,890,"1) 생태학적 연구\n장점 : 간편성, 신속성, 경제성 외 폭넓은 활용 가능성\n단점 : 자료자체의 불완전성, 생태학적 오류, 원인 요인과 질병 발생간의 선후관계 불명확\n2) 단면연구\n장점 : 비용, 노력, 시간적으로 경제적 연구설계, 지역사회 보건사업 기획 시 유용, 질병의 자연사나 규모를 모를 때 유용, 서서히 진행되어 발\n생시점 불분명하거나 진단까지 시간이 많이 걸리는 경우 적합\n단점 : 선택적 생존 바이어스 유발, 유병기간이 긴 환자가 짧은 환자에 비해 상대적으로 많이 포함, 질병 수준이나 위험요인의 노출 수준이\n드문 경우 단면연구 부적절\n3) 환자- 대조군 연구\n장점 : 비용과 시간의 효율성, 윤리적 문제 적음, 후향적 자료모아 연구할 수 있어 간편, 희귀 질환 연구, 긴 잠복기 질병 연구에 적합\n단점 : 선택 바이어스, 오분류 바이어스, 부정확한 정보 수집으로 인한 기억 소실 바이어스, 회상 바이어스"]}],
    "pm~915":["1747-1rkrvwx",{"sourceTables":{"question":[{"start":163,"end":307,"mode":"source","region":{"page":15,"rect":[70,675,525,769],"size":[595.32,841.92],"src":"assets/sources/pm-12/p0015.webp"}}]}}],
    "pm~918":["2129-k9ef5",{"recoveredExplanation":"","sourceTables":{},"sourceAnswerPages":[{"src":"assets/sources/pm-12/p0018.webp","page":18,"rect":[0,261.58,595.32,477],"size":[595.32,841.92]}],"edit":[370,633,""]}],
    "ps~21":["672-npdq7i",{"images":[],"images_a":["assets/img/ps/p0021_1.webp","assets/img/ps/p0021_2.webp"]}],
    "ps~223":["771-pn1yj8",{"sourceAnswerPages":[{"src":"assets/sources/ps/p0082.webp","page":82,"rect":[0,384,595.28,417],"size":[595.28,841.89]}],"sourcePages":[{"src":"assets/sources/ps/p0082.webp","page":82,"rect":[0,277.68,595.28,384],"size":[595.28,841.89]}],"edit":[5,15,""]}],
    "ps~320":["602-1ow6hzt",{"stem":"수지의 재접합에 대한 내용이다. 틀린 내용은?","choices":["소아에서는 수지절단의 경우 반드시 재접합술을 고려해야 한다.","혈관을 문합할 때 긴장이 심한 경우 정맥이식을 해서 긴장되지 않도록 한다.","일반적으로 동맥 1개에 정맥 2개의 비율로 봉합해준다.","일반적으로 신전건보다 굴곡건을 먼저 봉합한다.","절단지는 생리식염수나 링거액으로 적셔서 싼 다음 플라스틱 백이나 용기에 넣어서 봉합한 다음 섭씨 4도의 물이나 얼음물로 그 주위를 채워서 보관한다."]}],
    "ps~352-1":["815-18rl4ob",{"answerFigures":[{"src":"assets/sources/ps/p0126.webp","page":126,"rect":[34,661,460,784],"size":[595.28,841.89]}]}],
    "ps~409":["695-1cts8m4",{"edit":[5,70,""]}],
    "ps~454":["1209-1khxzlo",{"edit":[3,11,"1번 (22-20)\n같은 해설을 쓰는 앞 문항(23-17, 22-17)의 답은 2번입니다."]}],
    "ps~75":["897-btazg",{"stem":"20세 남성이 이태원에서 친구들과 술을 마시다가 다쳐서 응급실에 내원하였다. 성형외과 레지던트 1년차가 환자를 진찰하였을 때, 환자는 복시 및 왼쪽 안와 통증을 호소하였다. 다음은 환자가 내원 후 찍은 CT 소견이다. 레지던트 1년차가 다음으로 해야 하는 것은?","edit":[162,162,"\n\n(Lt. orbit 아래에 BOF 명확하게 보였음)"]}],
    "rm~111":["1474-86ac4b",{"source":"2025 3학년 재활의학 / 번호 미상","header":"**[2025 3학년 재활의학 / 번호 미상] (유사 기출: 23-05, 22-26, 21-26) 정답: ④ (요역동학검사)**"}],
    "rm~150":["1265-134vi5u",{"images":[],"images_a":["assets/img/rm/p0150_1.webp"]}],
    "rm~169":["1606-s1zm23",{"source":"2025 3학년 재활의학 / 번호 미상","header":"**[2025 3학년 재활의학 / 번호 미상] (유사 기출: 23-19, 20-21, 19-05, 18-13, 17-30, 16-01, 15-11, 12-1-03) 정답: ④ (보툴리눔 독소 주사와 연속 석고고정)**"}],
    "rm~175":["1559-46goq0",{"source":"2025 3학년 재활의학 / 번호 미상","header":"**[2025 3학년 재활의학 / 번호 미상] (유사 기출: 23-03, 22-18, 21-17) 정답: ② (저탄력 붕대로 압박한다.)**"}],
    "rm~218":["974-1l9gfuk",{"source":"2025 3학년 재활의학 / 번호 미상","header":"**[2025 3학년 재활의학 / 번호 미상] (유사 기출: 23-22, 22-01, 21-14, 20-16, 18-04) 정답: 연하재활**"}],
    "rm~4":["1372-eyxjrm",{"source":"2025 3학년 재활의학 / 번호 미상","header":"**[2025 3학년 재활의학 / 번호 미상] (유사 기출: 23-06, 22-25, 21-20, 19-23, 18-19, 17-02, 16-04) 정답: ① (노인들의 재활치료 목적은 기능의 유지에 있다.)**"}],
    "rm~68":["1965-118kcjv",{"source":"2025 3학년 재활의학 / 번호 미상","header":"**[2025 3학년 재활의학 / 번호 미상] (유사 기출: 23-30, ??-04) 정답: ④ (비스테로이드성 소염제)**"}],
    "rm~94":["1705-gw24sh",{"sourceTables":{}}],
    "su~146":["873-1rzbval",{"edit":[165,179,""]}],
    "su~16":["1095-ysx7ps",{"edit":[5,20,""]}],
    "su~273":["670-1whemh6",{"choices":["모유수유 중단 후 경과관찰","Triamcinolone","Cephalexin","Clotrimazole","유관배농"],"answer":[3],"answerText":"3","manualReview":false,"flag":false}],
    "su~350":["467-1nr0esc",{"choices":["방사선 치료","항암화학치료","호르몬 치료","Anti her2","성선자극호르몬 agonist"]}],
    "su~364-2":["695-cys4qr",{"edit":[14,25,""]}],
    "su~378":["1124-1d7u6nh",{"edit":[19,33,""]}],
    "su~472":["831-3xl1jy",{"choices":["경과관찰","수액공급","항생제","해열진통제","응급수술"],"answer":[5],"answerText":"5","manualReview":false,"flag":false}],
    "su~479":["1549-11x1vh",{"stem":"(지문 앞부분 복원 실패)\n위 점막 하층도 침범하는 소견을 보였다. 복강경 위 전절제술 후 4일째 복통과 발열이 있어 복부 컴퓨터촬영 (사진 7-1)을 하였고, 식도공장 문합부 주위로 공기를 포함한 액체가 저류되어 있었다. 위내시경 (사진 7-2)에서 문합 부위에 실이 노출되어 있었다. 환자는 식도 스텐트 삽입술 (사진 7-3)을 받았다. 이 환자에서 위전절제술 시행 후 발생한 합병증은 무엇인가?","choices":["역류성 식도염","위공장 문합부 누출","식도공장 문합부 누출","덤핑 증후군","Efferent loop syndrome"],"answer":[3],"answerText":"3","manualReview":false,"flag":false}],
    "su~487":["1746-11rerwe",{"choices":["가, 나, 다","가, 다","나, 라","라","가, 나, 다, 라"]}],
    "su~492":["4283-jt4wui",{"choices":["가, 나, 다","가, 다","나, 라","라","가, 나, 다, 라"]}],
    "su~57":["1421-n9yple",{"edit":[721,735,""]}],
    "su~658":["1586-m31cs4",{"questionFigureRegions":[{"src":"assets/sources/su/p0328.webp","page":328,"rect":[71,97.8,481,208.5],"size":[595.32,841.92]}]}],
    "su~696":["1148-13923kr",{"edit":[10,24,""]}],
    "su~82":["1016-1tkaaej",{"edit":[208,217,""]}],
    "su~877":["1636-3sctqj",{"stem":"다음 중 팽대부(Ampulla of Vater) 주위암의 설명 중 옳은 것을 고르시오.","choices":["팽대부종양은 선종(adenoma)이라 하더라도 성장을 하면서 담도폐쇄, 췌장염 등을 일으킬 수 있지만, 임종으로 전환되거나 이미 감춰진 암종이 있을 가능성이 없으므로 팽대부종양은 암종이든 선종이든 치료가 필요하지 않다.","팽대부암의 예후는 다른 췌두부암이나 원위부담도암에 비하여 양호하여 stage I 의 5 년 생존률은 40-70% 정도로 보고되고 있다.","팽대부암의 경우 항암치료나 방사선에 잘 반응하여 림프절 전이가 있더라도 내시경유두절제술(endoscopic papillectomy) 또는 경십이지장팽대부절제술 (transduodenal ampullectomy) 등으로 최소한의 절제를 한 후, 항암치료나 방사선 치료를 하는 것이 표준 치료이다.","내시경 역행담췌관 조영술에서 담관의 모든 확장은 드물고, 담도 끝에서 총담관 쪽으로만 폐쇄성 충만 결손이 보인다면 팽대부암을 강력하게 의심할 수 있다.","2cm 이하의 작은 팽대부종양이나 팽대부암의 국소 침윤 정도를 평가하는 데 있어서는 MRI 가 내시경초음파검사와 관강내 세경초음파검사(intraductal ultrasonography)보다 효과적이다."]}],
    "su~892":["1041-zdia1j",{"choices":["경과 관찰","항생제 치료","경피적 배액","비장 절제술","원위부 췌장절제술"],"answer":[4],"answerText":"4","manualReview":false,"flag":false}],
    "su~902-2":["1193-cjo52x",{"edit":[11,25,""]}],
    "uro~143":["729-1e4iy2k",{"choices":["요역동학 검사 후 수술적 치료를 권유한다.","배뇨일지, 요실금 검사 후 생활 습관 개선과 약물적 치료를 권한다.","경과 관찰한다.","(원문 공란)","수술적 치료가 가장 효과적이다."]}],
    "uro~208":["777-1ob5hu",{"sourceAnswerPages":[{"src":"assets/sources/uro/p0080.webp","page":80,"rect":[0,214.94,595.2,841.92],"size":[595.2,841.92]}],"edit":[225,235,""]}],
    "uro~267":["1995-1j595jr",{"images_a":["assets/img/uro/p0268_1.webp"]}],
    "uro~275":["625-1whsw9a",{"answerText":"4","edit":[3,3,"\n2학년 신장요로생식학 9-5 비뇨기계 손상 1032p. 해설 참고 – 문제가 똑같음.\n3학년 비뇨기과학 21-8 풀이 참고\n답: ④"]}],
    "uro~279":["546-1nuntur",{"answerText":"2","edit":[3,3,"\n3학년 비뇨기과학 본시 15-13 해설 참고\n답: ② 음경백막의 파열"]}],
    "uro~351":["1768-1y9tmw6",{"stem":"아래 각 문항에 대해서 가장 가능성 있는 진단명을 답가지 중에서 골라 답안지의 해당 칸에 표시하시오.\nR4. 2세 된 남아가 우측 음낭이 커지는 증상으로 내원하였다. 신체검사에서 우측 음낭 내 고환 위쪽에 3cm크기의 압통이 없고 단단하지 않은 종물이 만져녔다. 가장 가능성이 큰 질환 한 가지를 고르시오.","choices":["가. 물정삭증","나. 급성부고환염","다. 덩굴정맥류","라. 고환곁자취꼬임","마. 잠복고환","바. 고환암","사. 고환꼬임","아. 정액낭"],"answer":[1],"answerText":"1","manualReview":false,"flag":false,"edit":[591,617,"→ (2) 1cm 이내 + 나이 : 가, 마\n→"]}],
    "uro~358":["1327-5weqtc",{"sourceAnswerPages":[{"src":"assets/sources/uro/p0143.webp","page":143,"rect":[0,512.78,595.2,701],"size":[595.2,841.92]}]}],
    "uro~359":["781-1qnt9ek",{"answerFragment":true}],
    "uro~37":["571-1hrzw0g",{"sourceAnswerPages":[{"src":"assets/sources/uro/p0018.webp","page":18,"rect":[0,754.12,595.2,841.92],"size":[595.2,841.92]}],"edit":[85,99,""]}],
    "uro~82":["1055-1pc6bpt",{"stem":"아래 각 문항에 대해서 가장 가능성 있는 검사법을 답가지 중에서 골라 답안지의 해당 칸에 표시하시오.\n가. 콩팥요관방광단순촬영 (KUB)\n나. 배설성요로조영술 (IVP)\n다. 역방향요로조영술 (RGP)\n라. 배뇨방광요도조영술 (VCUG)\n마. 역방향요도조영술 (RGU)\n바. 초음파촬영술 (USG)\n사. 전산화단층촬영술 (CT)\n아. 자기공명영상술 (MRI)\n자. 99-DTPA 콩팥스캔\n차. DMSA 콩팥스캔\nR1. 콩팥손상이 의심되는 환자에서 시행할 가장 적절한 검사 한가지를 고르시오.\nR2. 양측콩팥의 상대적 기능을 알 수 있으며 요로막힘증에서 막힌 정도를 이뇨제 주사 전후의 차이로 감별할 수 있는 검사 한 가지를 고르시오.\nR3. 66세 남자환자에서 PSA 8.2ng/ml로 높아 시행한 전립선암으로 진단되었다. 다음으로 시행할 가장 적절한 검사 한 가지를 고르시오.","answerText":"R1. 사 / R2. 자 / R3. 아","manualReview":true,"sourcePages":[{"src":"assets/sources/uro/p0038.webp","page":38,"rect":[0,50.2,595.2,285.16],"size":[595.2,841.92]},{"src":"assets/sources/uro/p0038.webp","page":38,"rect":[0,333,595.2,366],"size":[595.2,841.92]},{"src":"assets/sources/uro/p0038.webp","page":38,"rect":[0,427,595.2,462],"size":[595.2,841.92]}],"sourceAnswerPages":[{"src":"assets/sources/uro/p0038.webp","page":38,"rect":[0,285.16,595.2,324],"size":[595.2,841.92]},{"src":"assets/sources/uro/p0038.webp","page":38,"rect":[0,376,595.2,418],"size":[595.2,841.92]},{"src":"assets/sources/uro/p0038.webp","page":38,"rect":[0,469,595.2,512],"size":[595.2,841.92]}],"edit":[0,343,"R1. 답: 사\nRenal injury는 CT 소견에 따라 grade1~5로 나눌 수 있습니다\n\nR2. 답: 자\n콩팥의 배설기능 저하가 의심되면 이뇨제를 정맥 주사한 후 다시 배설기 영상을 얻어 요로폐색을 진단할 수 있습니다\n\nR3. 답: 아\n전립선 암의 진단 및 평가에는 MRI가 주로 사용됩니다. CT에선 잘 보이지 않습니다"]}],
    "uro~94":["707-5qwznd",{"stem":"신세포암에 대한 설명으로 맞지 않은 것은?","choices":["투명세포 신세포암종이 가장 흔한 아형이다.","영상검사에서 신세포암이 의심될 경우 대부분 경우에서 신생검을 통한 조직병리 진단이 필요하다.","Bosniak classification categoty IIF 복합 낭성 신종물은 악성 종양일 가능성이 5-10%이므로 6~12개월 간격으로 주기적 영상검사가 필요하다.","폰히펠-린다우병에서 발생하는 유전성 투명세포 신세포암종의 경우 양측성 신세포암종이 발생하는 경우가 흔하다.","집합관 신세포암종의 경우 대부분에서 투명세포 신세포암보다 예후가 나쁘다."]}]
  };
  function signature(q){
    const text=JSON.stringify([q.sourceDocument,q.pdfPage,q.source,q.year,q.examTags,q.stem,q.choices,q.answer,
      q.originalAnswerText,q.learnerExplanation,q.questionExplanation,q.recoveredExplanation,q.sourcePages,
      q.sourceAnswerPages,q.images,q.images_a,q.questionFigureRegions,q.answerFigures,q.sourceTables,q.sourceTableImages]);
    let h=2166136261;
    for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);
    return text.length+'-'+(h>>>0).toString(36);
  }
  function apply(q){
    const row=records[C.key(q.sid,q.no)];
    if(!row||q.adminCorrection||q.sourceAudit||signature(q)!==row[0])return q;
    const {edit,...fields}=JSON.parse(JSON.stringify(row[1]));
    const next={...q,...fields,sourceAudit:row[0]};
    // Retain the pre-edit text under the precise zone used by older clients.
    function remember(zone,text){
      if(!text)return;
      while(Object.hasOwn(next.priorReading||{},zone))zone='audit-'+zone;
      next.priorReading={...next.priorReading,[zone]:text};
    }
    if(edit){
      const [from,to,insert]=edit, text=C.explanationOf(q);
      if(from<0||from>to||to>text.length)return q;
      next.learnerExplanation=text.slice(0,from)+insert+text.slice(to);
      next.originalAnswerText=next.learnerExplanation;
      delete next.questionExplanation;
      delete next.recoveredExplanation;
      remember(q.learnerExplanation?'learner-explain':q.questionExplanation?'question-explain':
        q.recoveredExplanation?'recovered-explain':'source-explain',text);
    }
    if(fields.stem!==undefined||fields.choices||fields.answer){
      next.importBasis=q.importBasis||[q.stem,q.choices,q.answer];
      next.header=q.source;
      next.headerHtml='';
      if(fields.stem!==undefined||fields.choices){
        const prefix=q.learnerPreviousQuestion?'learner-':q.questionRevision?'revised-':'';
        const after=next.learnerPreviousQuestion?'learner-':'revised-';
        if(q.stem!==next.stem||prefix!==after)remember(prefix+'stem',q.stem);
        q.choices.forEach((choice,i)=>{
          const old=q.questionRevision==='pm-424-mcq'?'':q.editorialPreviousChoices&&q.editorialPreviousChoices[i]!==choice?'editorial-':prefix;
          const current=next.editorialPreviousChoices&&next.editorialPreviousChoices[i]!==next.choices[i]?'editorial-':after;
          if(choice!==next.choices[i]||old!==current)remember(old+'ch-'+i,choice);
        });
        next.originalQuestionText=fields.originalQuestionText||[next.stem,...next.choices].join('\n');
        next.questionRevision='review-'+row[0];
        next.searchText='';
      }
      if(fields.answer){
        next.flag=next.manualReview=!fields.answer.length;
        if(fields.answer.length)next.shortAnswer=false;
      }
      // Only answer position, option count or type changes invalidate an attempt.
      if(next.choices.length!==q.choices.length||JSON.stringify(next.answer)!==JSON.stringify(q.answer)||
         !!q.shortAnswer!==!!next.shortAnswer)next.gradingVersion='review-'+row[0];
    }
    if(fields.sourceAnswerPages?.length)next.sourceAnswerStartPage=fields.sourceAnswerPages[0].page;
    return next;
  }
  return Object.freeze({apply,signature,ids:Object.freeze(Object.keys(records))});
});
