const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict"),path=require("node:path");
const root=path.join(__dirname,".."),html=fs.readFileSync(path.join(root,"admin/profitability.html"),"utf8"),src=fs.readFileSync(path.join(root,"admin/profitability.js"),"utf8");
const dashboard=fs.readFileSync(path.join(root,"admin/dashboard-v2.html"),"utf8"),scripts=Array.from(dashboard.matchAll(/<script>([\s\S]*?)<\/script>/g),x=>x[1]);
const FixedDate=class extends Date{constructor(...args){super(...(args.length?args:["2026-12-22T12:00:00Z"]))}static now(){return Date.parse("2026-12-22T12:00:00Z")}};
class El{
 constructor(id){this.id=id;this.hidden=true;this.textContent="";this.handlers={};this.attrs={};this.children=[];this.style={};this.classes=new Set();this.classList={toggle:(x,f)=>{const has=f===undefined?!this.classes.has(x):!!f;if(has)this.classes.add(x);else this.classes.delete(x);return has},contains:x=>this.classes.has(x),remove:(...xs)=>xs.forEach(x=>this.classes.delete(x))}}
 addEventListener(k,fn){this.handlers[k]=fn}
 setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}getAttribute(k){return this.attrs[k]}
 insertAdjacentHTML(pos,html){this.appended=html}querySelectorAll(){return this.children}
 contains(t){return this===t}focus(){this.focused=true}
 append(...nodes){this.children.push(...nodes)}replaceChildren(...nodes){this.children=nodes;this.textContent=""}
}
const tick=()=>new Promise(r=>setImmediate(r));
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:0,maximumFractionDigits:2}).format(n/100);
const sm=(count=2,reviewed=2)=>({count,reviewed_count:reviewed,excluded_count:count-reviewed,booking_value_minor:200000,excluded_booking_value_minor:count>reviewed?100000:0,recorded_refunds_minor:count>reviewed?5000:0,reviewed_net_sales_minor:190000,reviewed_supplier_cost_minor:130000,reviewed_direct_expenses_minor:5000,reviewed_gross_profit_minor:60000,reviewed_contribution_minor:55000,gross_margin:31.58,contribution_margin:28.95,reasons:{refund:count-reviewed,tax:0,missing_cost:0,cost_review:0}});
function profit(period,summaryOnly=false,incomplete=false,zero=false){
 const conf=zero?{...sm(0,0),booking_value_minor:0,reviewed_net_sales_minor:0,reviewed_supplier_cost_minor:0,reviewed_direct_expenses_minor:0,reviewed_gross_profit_minor:0,reviewed_contribution_minor:0,gross_margin:null,contribution_margin:null}:sm();
 const comp=zero?{...conf}:sm(incomplete?3:2,2);const gen=zero?0:20000,net=incomplete||zero?null:35000;
 const d={success:true,filters:{...period,basis:period.basis||"confirmed"},generated_at:"2026-12-22T12:00:00Z",confirmed:conf,completed:comp,general_expenses_minor:gen,undated_confirmed:0,undated_completed:0,estimated_operating_result_minor:net,estimated_operating_margin:net===null?null:18.42};
 if(!summaryOnly){
  const base={destination:"Goa",employee:"Employee A",confirmed_day:"2026-12-01",completed_day:"2026-12-10",booking_value_minor:100000,net_sales_minor:95000,recorded_supplier_cost_minor:60000,direct_expenses_minor:5000,recorded_refunds_minor:0,gross_profit_minor:35000,contribution_minor:30000,contribution_margin:31.58,eligible:true};
  const b=[{...base,id:1,booking_code:"BOOK-A"},{...base,id:2,booking_code:"BOOK-B",destination:"Bali",net_sales_minor:95000,recorded_supplier_cost_minor:100000,gross_profit_minor:-5000,contribution_minor:-10000,contribution_margin:-10.53},{...base,id:3,booking_code:"BOOK-C",eligible:false,reason:"refund",net_sales_minor:null,gross_profit_minor:null,contribution_minor:null,contribution_margin:null,recorded_refunds_minor:5000}];
  d.details={by_destination:zero?[]:[{...conf,label:"Goa"}],by_employee:zero?[]:[{...conf,label:"Employee A"}],bookings:zero?[]:b,monthly:[{...comp,month:"2026-12",general_expenses_minor:gen,estimated_operating_result_minor:net}],general_expense_categories:zero?[]:[{category:"Salaries",count:1,amount_minor:gen}],reason_labels:{refund:"Refund needs contractual/tax reconciliation",tax:"Tax",missing_cost:"Missing cost",cost_review:"Cost review"}};
 }
 return d;
}
function mis(period){
 return {success:true,filters:{...period,employee:null,destination:""},generated_at:"2026-12-22T12:00:00Z",sales:{summary:{new_leads:10,cohort_quoted:6,cohort_booked:2,open_leads:8,bookings:4,booking_value_minor:12000000,cohort_conversion:20},by_destination:[],by_employee:[]},
 finance:{summary:{receipts_period_minor:10000000,supplier_paid_period_minor:4000000,refunds_period_minor:1000000,expenses_period_minor:500000,customer_outstanding_minor:2000000,pending_verification_minor:200000,supplier_outstanding_minor:3000000,supplier_overdue_minor:500000,supplier_due_minor:1500000,reviewed_count:2,confirmed_count:4,reviewed_net_sales_minor:10000000,reviewed_contribution_minor:2000000}},
 followups:{due_today:2,overdue:3},operations:{departing_7:1,pretrip_pending:2}};
}
function setup(page,{token="admin",status=200,incomplete=false,zero=false,search=""}={}){
 const els=Object.fromEntries(Array.from(page.matchAll(/\bid="([^"]+)"/g),x=>[x[1],new El(x[1])]));
 for(const [id,value] of Object.entries({preset:"month",basis:"confirmed",search:"",sort:"highest",status:"all",healthPeriod:"month"}))if(els[id])els[id].value=value;
 if(els.overviewPanel)els.overviewPanel.hidden=false;
 const doc={getElementById:id=>els[id],createElement:t=>new El(t),handlers:{},addEventListener(k,fn){this.handlers[k]=fn}};
 const calls=[],options={status,incomplete,zero},pending=[];
 const storage={getItem:()=>token,removeItem:()=>{token=null;}};
 const loc={search,hash:"",replace:()=>{}};
 const mql={addEventListener(k,fn){this.handler=fn}};
 const ctx={document:doc,sessionStorage:storage,location:loc,window:{matchMedia:()=>mql,addEventListener(k,fn){this[k]=fn}},fetch:async(url,opts)=>{
  calls.push([url,opts]);const u=new URL(url),last=u.pathname.split("/").pop();let s=200,data;
  if(last==="profitability"){s=options.status;const period={from:u.searchParams.get("from"),to:u.searchParams.get("to"),basis:u.searchParams.get("basis")||"confirmed"};data=profit(period,u.searchParams.get("summary")==="1",options.incomplete,options.zero);if(options.defer)return new Promise(resolve=>pending.push(()=>resolve({ok:s===200,status:s,json:async()=>data})));}
  else if(last==="reports")data=mis(Object.fromEntries(u.searchParams.entries()));
  else if(last==="me")data={authenticated:true};
  else data={[last]:[]};
  return {ok:s===200,status:s,json:async()=>data};
 },console,AbortController,URL,URLSearchParams,Date:FixedDate,Intl};
 vm.createContext(ctx);if(page===html)vm.runInContext(src,ctx);else for(const s of scripts)vm.runInContext(s,ctx);
 return {els,doc,calls,ctx,options,pending};
}
const bodyRows=(t,id)=>t.els[id].children[0].children[1].children;
(async()=>{
 let t=setup(html);await tick();
 assert(!t.els.workspace.hidden);assert.equal(t.els.confirmedCoverage.textContent,"2 of 2 reviewed");assert.equal(t.els.completedMetrics.children.at(-1).children[1].textContent,money(35000));
 assert.equal(bodyRows(t,"bookings")[0].children[0].textContent,"BOOK-A");assert.equal(bodyRows(t,"bookings")[1].children[0].textContent,"BOOK-B");
 t.els.sort.value="lowest";t.els.sort.handlers.change();assert.equal(bodyRows(t,"bookings")[0].children[0].textContent,"BOOK-B");
 t.els.status.value="incomplete";t.els.status.handlers.change();assert.equal(bodyRows(t,"bookings").length,1);assert.equal(bodyRows(t,"bookings")[0].children[0].textContent,"BOOK-C");
 t.els.status.value="all";t.els.search.value="Bali";t.els.search.handlers.input();assert.equal(bodyRows(t,"bookings").length,1);
 console.log("PASS detailed page: summaries, ranking, lowest margin sort, reconciliation filter and search");
 t.els.preset.value="12months";t.els.preset.handlers.change();assert.equal(t.els.from.value,"2026-01-01");assert(t.els.workspace.hidden);
 t.els.basis.value="completed";t.els.basis.handlers.change();t.els.filters.handlers.submit({preventDefault(){}});await tick();assert(!t.els.workspace.hidden);assert(t.calls.at(-1)[0].includes("basis=completed"));
 console.log("PASS date/basis filters, twelve-month range and refresh");
 t=setup(html,{search:"?from=2026-11-01&to=2026-11-30"});await tick();assert.equal(t.els.from.value,"2026-11-01");assert.equal(t.els.to.value,"2026-11-30");
 t=setup(html,{incomplete:true});await tick();assert.equal(t.els.completedMetrics.children.at(-1).children[1].textContent,"—");assert(!t.els.completedIssues.hidden);
 t=setup(html,{zero:true});await tick();assert.equal(t.els.confirmedMetrics.children.at(-1).children[1].textContent,"—");assert.equal(t.els.completedMetrics.children.at(-1).children[1].textContent,"—");
 for(const opts of [{status:401},{status:503},{token:null}]){t=setup(html,opts);await tick();assert(t.els.workspace.hidden);assert(t.els.message.className.includes("error"));if(!opts.token&&Object.hasOwn(opts,"token"))assert.equal(t.calls.length,0);}
 console.log("PASS linked date range, incomplete/empty records, unauthorized and error states");
 t=setup(dashboard);await tick();assert(!t.els.healthData.hidden);assert(!t.els.profitData.hidden);assert.equal(t.els.profitOperating.textContent,money(35000));assert.equal(t.els.profitCompleted.textContent,money(55000));assert(t.els.profitReportLink.href.includes("from=2026-12-01"));assert.equal(t.calls.filter(x=>x[0].includes("profitability?")).length,1);assert(t.calls.find(x=>x[0].includes("profitability?"))[0].includes("summary=1"));
 t.els.healthPeriod.value="previous";t.els.healthPeriod.handlers.change();await tick();assert(t.els.profitReportLink.href.includes("from=2026-11-01"));
 t=setup(dashboard,{status:503});await tick();assert(!t.els.healthData.hidden);assert(t.els.profitData.hidden);assert(t.els.profitStatus.textContent.includes("unavailable"));
 t=setup(dashboard,{incomplete:true});await tick();assert.equal(t.els.profitOperating.textContent,"—");assert(t.els.profitNote.textContent.includes("Net estimate withheld"));
 t=setup(dashboard,{token:null});await tick();assert(t.els.healthData.hidden);assert.equal(t.calls.length,0);
 t=setup(dashboard);await tick();t.options.defer=true;t.els.healthPeriod.value="previous";t.els.healthPeriod.handlers.change();await tick();assert.equal(t.pending.length,1);t.els.logout.handlers.click();t.pending[0]();await tick();assert(t.els.healthData.hidden);assert(t.els.profitData.hidden);
 console.log("PASS main dashboard: real summary, selected-period sync, independent failure, incomplete records and logout protection");
})().catch(e=>{console.error(e);process.exitCode=1});
