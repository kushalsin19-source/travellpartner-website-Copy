import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const fields=["adult_count","child_count","infant_count","travellers"];
for(const file of ["admin/crm.html","employee/crm.html"]){
 test(file+" calculates total, preserves legacy count and sends a numeric split",()=>{
  const html=readFileSync(new URL("../"+file,import.meta.url),"utf8");
  const helper=html.slice(html.indexOf("// Guest breakdown is optional;"),html.indexOf('wireGuestCounts($("'));
  assert.ok(helper.length>100);
  const inputs=Object.fromEntries(fields.map(k=>[k,{value:"",readOnly:false,validity:"",setCustomValidity(v){this.validity=v},addEventListener(){}}]));
  const form={elements:{namedItem:k=>inputs[k]}};
  const context=vm.createContext({FormData:class {constructor(){return fields.map(k=>[k,inputs[k].value])}},form});
  vm.runInContext(helper,context);
  function run(code){return JSON.parse(JSON.stringify(vm.runInContext(code,context)))}
  inputs.travellers.value="3";assert.deepEqual(run("leadGuestPayload(form)"),{travellers:3});
  inputs.adult_count.value="2";inputs.child_count.value="1";inputs.infant_count.value="1";
  assert.deepEqual(run("leadGuestPayload(form)"),{adult_count:2,child_count:1,infant_count:1,travellers:4});
  assert.equal(inputs.travellers.readOnly,true);
  assert.equal(run('leadGuestLabel({travellers:4,adult_count:2,child_count:1,infant_count:1})'),"4 (2 adults, 1 child, 1 infant)");
  assert.equal(run('leadGuestLabel({travellers:3,adult_count:null,child_count:null,infant_count:null})'),"3");
  inputs.adult_count.value="10000";vm.runInContext("syncGuestTotal(form)",context);
  assert.match(inputs.adult_count.validity,/Total guests/);
  for(const key of fields)inputs[key].value="";
  assert.deepEqual(run("leadGuestPayload(form)"),{travellers:null});assert.equal(inputs.travellers.readOnly,false);
  assert.equal(inputs.adult_count.validity,"");
 });
}
