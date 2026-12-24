import { readFileSync as r, writeFileSync as w } from "fs"; import { spawnSync } from "child_process";
const A="actions/crm/opportunities/", F="app/[locale]/(routes)/crm/opportunities/components/";
const N=F+"NewOpportunityForm.tsx", U=F+"UpdateOpportunityForm.tsx", R=A+"run.ts";
const nth=(s,a,b,n)=>{let i=-1;for(let k=0;k<=n;k++){i=s.indexOf(a,i+1);if(i<0)throw Error("not found "+a)}return s.slice(0,i)+b+s.slice(i+a.length)};
const faults=[];
for(const v of ["create","update"])for(const k of ["budget","expected_revenue"])faults.push([`${v} ${k}: parseFloat`,A+v+"-opportunity.ts",`await readAmount(${k})`,`${k} ? parseFloat(${k}) : undefined`,0]);
faults.push(["refused treated as empty",R,"if (amount === null) throw","if (false) throw",0],["empty saved as 0",R,'? undefined : parseFloat(amount)','? 0 : parseFloat(amount!)',0],["0 not saved",R,"parseFloat(amount);","parseFloat(amount) || undefined;",0],["server message not translated",R,'(await getTranslations("Validation"))("amount")','"Invalid amount"',0]);
for(const [n,f] of [["new",N],["edit",U]]){for(const i of [0,1])faults.push([`${n} form: number input ${i}`,f,'type="text"\n                          inputMode="decimal"','type="number"',i],[`${n} form: plain schema ${i}`,f,": amountText",": z.string()",i]);faults.push([`${n} form: no error map`,f,", { error: zodErrorMap(v) }","",0]);}
for(const k of ["budget","expected_revenue"])faults.push([`edit form: ${k} filled in the page's format`,U,`String(initialData.${k} ?? "")`,`Number(initialData.${k} ?? 0).toLocaleString(locale)`,0]);
faults.push(["1,250 accepted","lib/amount.ts","if (/^-?[1-9]\\d{0,2}[.,]\\d{3}$/.test(s)) return null;","",0]);
const T=["--ci","-i","actions/crm/__tests__/typed-amounts.test.ts","__tests__/crm/opportunity-amount-fields.test.tsx","-t","opportunity|form|opened"];
const run=()=>{const p=spawnSync("node_modules/.bin/jest",T,{encoding:"utf8"});const o=p.stdout+p.stderr;return {code:p.status,sum:(o.match(/^Tests:.*$/m)||["no summary"])[0],suite:/Test suite failed to run/.test(o),o}};
const base=run();console.log("FAULT baseline",base.code,base.sum);let bad=base.code!==0;
for(const [name,file,a,b,n] of faults){const s=r(file,"utf8");w(file,nth(s,a,b,n));const x=run();w(file,s);const ok=x.code!==0&&!x.suite&&/failed/.test(x.sum);if(!ok){bad=true;console.log(x.o.slice(-3000))}console.log("FAULT",ok?"caught":"NOT CAUGHT",name,"|",x.sum);}
console.log("FAULT total",faults.length);process.exit(bad?1:0);
