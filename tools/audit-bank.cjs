'use strict';
// Usage: node tools/audit-bank.cjs [bank directory] [review.json]
// Read-only structural screening of packaged questions in the compiled bank.
// A flag requires source review. Neither a flag nor a clean row is a clinical judgment.
// Reports contain question IDs, document/region references and rule names only.
const fs=require('node:fs'), path=require('node:path');
function readData(root,file){
  const s=fs.readFileSync(path.join(root,file),'utf8');
  return JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1));
}
function inspectBank(root,postprocess=x=>x){
  const C=require(path.join(root,'content-core.js'));
  const {subjects,sourceDocuments}=readData(root,'question-bank.js');
  const {assets}=readData(root,'offline-data.js');
  const all=subjects.flatMap(s=>s.items.map(q=>postprocess(q)));
  return require('../bank-audit.js')(C,all,sourceDocuments,assets);
}
module.exports={inspectBank};
if(require.main===module){
  const {items,...stats}=inspectBank(path.resolve(process.argv[2]||'.'));
  if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify({...stats,items},null,2)+'\n');
  console.log(JSON.stringify(stats,null,2));
  if(stats.errors)process.exitCode=1;
}
