import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const fields=["adult_count","child_count","infant_count","travellers"];
function element(tag="div"){
 const el={tag,value:"",readOnly:false,validity:"",dataset:{},style:{},children:[],hidden:false,
  setCustomValidity(v){this.validity=v},addEventListener(){},
  append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=[...nodes]},
  querySelectorAll(sel){const prop=sel==="[data-age]"?"age":"ageList";const out=[];function walk(n){for(const c of n.children||[]){if(Object.hasOwn(c.dataset||{},prop))out.push(c);walk(c)}}walk(this);return out},
  querySelector(sel){return this.querySelectorAll(sel)[0]||null}};
 return el;
}
for(const file of ["admin/crm.html","employee/crm.html"]){
 test(file+" calculates total, shows child/infant ages, preserves optional ages and legacy totals",()=>{
  const html=readFileSync(new URL("../"+file,import.meta.url),"utf8");
  const helper=html.slice(html.indexOf("// Guest breakdown is optional;"),html.indexOf('wireGuestCounts($("'));
  assert.ok(helper.length>100);
  const inputs=Object.fromEntries(fields.map(k=>[k,element("input")]));
  const child=element(),infant=element();
  const form={elements:{namedItem:k=>inputs[k]},querySelector:s=>s.includes('"child"')?child:infant};
  const context=vm.createContext({FormData:class {constructor(){return fields.map(k=>[k,inputs[k].value])}},document:{createElement:element},form});
  vm.runInContext(helper,context);
  function run(code){return JSON.parse(JSON.stringify(vm.runInContext(code,context)))}
  inputs.travellers.value="3";assert.deepEqual(run("leadGuestPayload(form)"),{travellers:3});
  assert.equal(child.hidden,true);assert.equal(infant.hidden,true);
  inputs.adult_count.value="2";inputs.child_count.value="2";inputs.infant_count.value="1";
  assert.deepEqual(run("leadGuestPayload(form)"),{adult_count:2,child_count:2,infant_count:1,travellers:5});
  assert.equal(inputs.travellers.readOnly,true);assert.equal(child.hidden,false);assert.equal(infant.hidden,false);
  const ages=child.querySelectorAll("[data-age]");assert.equal(ages.length,2);assert.equal(ages[0].max,"17");
  ages[0].value="6";infant.querySelector("[data-age]").value="14";
  assert.deepEqual(run("leadGuestPayload(form)"),{adult_count:2,child_count:2,infant_count:1,child_ages:[6,null],infant_ages:[14],travellers:5});
  assert.match(run('leadGuestLabel({travellers:5,adult_count:2,child_count:2,infant_count:1,child_ages:[6,null],infant_ages:[14]})'),/Child ages: 6 years, unknown · Infant ages: 14 months/);
  assert.equal(run('leadGuestLabel({travellers:3,adult_count:null,child_count:null,infant_count:null})'),"3");
  inputs.child_count.value="3";vm.runInContext("syncGuestTotal(form)",context);
  assert.equal(child.querySelectorAll("[data-age]").length,3);assert.equal(child.querySelector("[data-age]").value,"6");
  inputs.child_count.value="0";vm.runInContext("syncGuestTotal(form)",context);assert.equal(child.hidden,true);
  assert.deepEqual(run("leadGuestPayload(form)"),{adult_count:2,child_count:0,infant_count:1,infant_ages:[14],travellers:3});
  inputs.adult_count.value="10000";vm.runInContext("syncGuestTotal(form)",context);
  assert.match(inputs.adult_count.validity,/Total guests/);
  for(const key of fields)inputs[key].value="";
  assert.deepEqual(run("leadGuestPayload(form)"),{travellers:null});assert.equal(inputs.travellers.readOnly,false);
  assert.equal(inputs.adult_count.validity,"");assert.equal(infant.hidden,true);
  inputs.child_count.value="31";vm.runInContext("syncGuestTotal(form)",context);
  assert.equal(child.querySelectorAll("[data-age]").length,0);assert.ok(child.querySelector("[data-age-list]"));
 });
}
