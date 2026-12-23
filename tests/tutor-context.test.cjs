'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../formula-data.js');
require('../formula.js');
const {prompt,freshPrompt}=require('../tutor.js');
const never=()=>{throw Error('looked at a hidden field');};
test('independent prompt reads only problem text, shared stem and choices',()=>{
  const item={sid:'pm',no:'12345',stem:'질문?',sharedCase:{text:'공통'},choices:['가','나']};
  for(const key of ['source','answer','section','adminCorrection','originalAnswerText','bodyHtml'])Object.defineProperty(item,key,{get:never});
  const result=prompt({item,question:freshPrompt,subject:'반드시 제외',independent:true,memo:never,explanation:never,attached:1});
  assert.match(result.text,/공통[\s\S]+질문\?[\s\S]+1\. 가\n2\. 나/);
  assert.doesNotMatch(result.text,/반드시 제외|\[정답 번호\]|\[해설\]|\[학생 메모\]/);
  assert.match(result.text,/그림\] 1장/);
});
test('regular mode transcribes restored formulas and uses current notes and answer',()=>{
  const bank=require('../tools/review-worker/start.cjs').load(),C=require('../content-core.js');
  const result=prompt({item:bank.get('pm~871'),subject:'수업',question:'질문',memo:()=> '내 메모',explanation:C.explanationOf});
  assert.match(result.text,/\\frac/);
  assert.match(result.text,/내 메모/);
  const detached=prompt({subject:'수업',question:'다른 질문',explanation:never,memo:never});
  assert.doesNotMatch(detached.text,/내 메모|\\frac/);
});
