import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const file=n=>readFileSync(new URL("../"+n,import.meta.url),"utf8");
function fixture({permissions=["leads.view_assigned","quotations.manage_assigned"],search=""}={}){
 const elements=new Map(),calls=[],loaded=[],lead={id:7,customer_name:"QA assigned",destination:"Goa",travellers:2},state={permissions,assigned:true};
 const el=id=>{if(!elements.has(id))elements.set(id,{id,hidden:false,value:"",textContent:"",children:[],replaceChildren(...c){this.children=c},append(...c){this.children.push(...c)}});return elements.get(id)};
 const sandbox={document:{getElementById:el,querySelectorAll:()=>[]},window:{addEventListener(){}},sessionStorage:{getItem:()=> "employee-test",removeItem(){}},location:{search,replace(){}},setInterval(){},URLSearchParams,Option:class{constructor(label,value){this.label=label;this.value=value}},Error,loadQuotes:async id=>{loaded.push(id)},fetch:async(url,opts)=>{
  const path=new URL(url).pathname;calls.push({path,auth:opts.headers.Authorization});let data={},status=200;
  if(path.endsWith("/me"))data={employee:{permissions:state.permissions,must_change_password:false}};
  else if(path.endsWith("/crm/quotation-leads"))data={leads:state.assigned?[lead]:[],next:null};
  else if(path.includes("/leads/7/quotations")){if(!state.assigned)status=404;else if(path.endsWith("/context"))data={settings:{advance_percent:25}};else data={items:[{id:100}],next:null}}
  else status=404;
  return {status,ok:status===200,json:async()=>({success:status===200,...data})}
 }};
 vm.createContext(sandbox);vm.runInContext(file("employee/quotation-workspace.js"),sandbox);
 return {state,calls,loaded,el,run:code=>vm.runInContext(code,sandbox)}
}
test("Employee quotation workspace lists only assigned leads and rejects forged lead IDs",async()=>{
 const x=fixture({search:"?lead=99"});await x.run("loadWorkspace()");assert.equal(x.el("detail").hidden,true);assert.match(x.el("message").textContent,/not assigned/);assert.deepEqual(x.loaded,[]);
 await x.run("selectLead(7)");assert.equal(x.el("detail").hidden,false);assert.deepEqual(x.loaded,[7]);assert.match(x.el("leadHeading").textContent,/QA assigned/);
 await x.run("verifyQuotationAccess(7,11,100)");assert.ok(x.calls.every(c=>c.auth==="Bearer employee-test"));
 await assert.rejects(x.run('request("https://travellpartner-admin-api.kushalsin19.workers.dev/api/admin/crm/payment-settings")'),/Invalid employee API endpoint/);
 x.state.assigned=false;await assert.rejects(x.run("verifyQuotationAccess(7,11,100)"));assert.equal(x.el("detail").hidden,true);assert.equal(x.el("workspace").hidden,true);assert.equal(x.el("leadHeading").textContent,"");
});
test("Employee without assigned quotation permission cannot initialize workspace",async()=>{
 const x=fixture({permissions:["leads.view_assigned"]});await x.run("loadWorkspace()");assert.equal(x.el("workspace").hidden,true);assert.match(x.el("message").textContent,/not assigned/);assert.equal(x.calls.length,1);
});
test("Shared builder is wired to both roles, and employee navigation requires quote permission",()=>{
 for(const page of ["employee/quotations.html","admin/crm.html"])assert.match(file(page),/src="\/quotation-builder\.js\?v=/);
 assert.match(file("employee/index.html"),/Open My Quotations/);assert.match(file("employee/crm.html"),/id="quotationLink"[^>]*>\+ Create Quotation/);
 const builder=file("quotation-builder.js");assert.match(builder,/Download Premium PDF/);assert.match(builder,/Download Word \(\.docx\)/);assert.match(builder,/verifyQuotationAccess\(lead\.id,q\.id,v\.id\)/);assert.match(builder,/accept\.hidden=!quotationCanAccept\(\)/);
});
