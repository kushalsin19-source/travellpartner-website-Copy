// Isolated simulated DOM and workbook export, no production data or network.
const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const html=fs.readFileSync(__dirname+"/../admin/reports.html","utf8"),src=fs.readFileSync(__dirname+"/../admin/reports.js","utf8"),excel=require("../admin/reports-xlsx.js");
class E{
 constructor(tag){this.tagName=tag;this.children=[];this.textContent="";this.value="";this.hidden=false;this.disabled=false;this.listeners={};this.style={};this.attributes={};}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v}
 addEventListener(k,v){this.listeners[k]=v}
 dispatch(k){return this.listeners[k]?.({preventDefault(){}})}
}
function data(filters){
 const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
 const summary={new_leads:4,cohort_quoted:3,cohort_booked:1,cohort_conversion:25,cohort_lost:1,open_leads:2,quoted_leads:3,quotations:3,quote_versions:4,bookings:1,booking_value_minor:10700000};
 const finance={receipts_period_minor:7000000,supplier_paid_period_minor:3000000,confirmed_count:1,unconfirmed_count:0,confirmed_total_minor:10700000,received_confirmed_minor:7000000,customer_outstanding_minor:3700000,unconfirmed_received_minor:0,pending_verification_minor:0,supplier_cost_minor:8000000,supplier_paid_minor:3000000,supplier_outstanding_minor:5000000,supplier_unscheduled_minor:0,supplier_overdue_minor:500000,supplier_due_minor:4500000,missing_cost_count:0,draft_cost_count:0,unknown_tax_count:0,reviewed_count:1,reviewed_net_sales_minor:10000000,reviewed_contribution_minor:2000000,refunded_review_count:0,refunds_period_minor:100000,expenses_period_minor:50000,unallocated_expenses_period_minor:50000,refunds_current_minor:100000,retained_current_minor:6900000};
 const groups=[{id:1,label:"=1+1",...summary}],money=[{id:1,label:"=1+1",...finance}];
 const operations={confirmed_trips:1,departing_7:1,departing_30:1,pretrip_pending:1,travelling:0,completed:0,undated:0,not_started:0,preparing:1,ready:0,pending_hotels:1,pending_transport:1,pending_driver:0,pending_vouchers:1,pending_briefing:1,pending_feedback:0,
 upcoming:[{case_id:1,booking_code:"TP-BK-1",destination:"Goa",employee_name:"=1+1",departure:today,return_date:"",pre_done:1,stage:"preparing"}],upcoming_limited:false};
 return {success:true,filters:{from:filters.get("from"),to:filters.get("to"),employee:filters.get("employee")===""?null:Number(filters.get("employee")),destination:filters.get("destination")},generated_at:new Date().toISOString(),today,options:{employees:[{id:1,name:"=1+1",active:1}],destinations:["Goa"]},sales:{summary,by_employee:groups,by_destination:[{...groups[0],label:"Goa"}],by_source:[{...groups[0],label:"website"}],statuses:[{status:"new",leads:4}]},finance:{summary:finance,by_employee:money,by_destination:[{...money[0],label:"Goa"}]},trend:[{day:today,leads:4,quote_versions:4,bookings:1,booking_value_minor:10700000,receipts_minor:7000000,supplier_paid_minor:3000000,refunds_minor:100000,expenses_minor:50000}],operations,followups:{pending:2,overdue:1,due_today:1}};
}
function setup({missing=false,empty=false}={}){
 const ids=[...html.matchAll(/<([a-z\d]+)[^>]*\bid="([^"]+)"[^>]*>/gi)];
 const elements=Object.fromEntries(ids.map(m=>{const e=new E(m[1]);e.hidden=/\shidden(?:\s|>)/.test(m[0]);return [m[2],e]}));
 let requests=0,exported=null,last=null,status=200;
 const fetch=async(url,req)=>{
  requests++;assert.equal(req.headers.Authorization,"Bearer synthetic");assert.equal(req.method,"GET");
  last=new URL(url);const d=data(last.searchParams);
  if(empty){for(const r of [d.sales.summary,d.finance.summary,d.operations,d.followups])for(const k of Object.keys(r))if(typeof r[k]==="number")r[k]=0;d.sales.summary.cohort_conversion=null;for(const k of ["by_employee","by_destination","by_source","statuses"])d.sales[k]=[];d.finance.by_employee=[];d.finance.by_destination=[];d.operations.upcoming=[];d.trend=[];}
  return {ok:status===200,status,json:async()=>status===200?structuredClone(d):{success:false}};
 };
 const context=vm.createContext({document:{getElementById:id=>elements[id],createElement:tag=>new E(tag)},window:{MISExcel:{download:(s,n)=>{exported={sheets:structuredClone(s),name:n,bytes:excel.build(s)}}}},sessionStorage:{getItem:()=>missing?null:"synthetic"},Date,Intl,URL,URLSearchParams,AbortController,fetch,console});
 const run=code=>vm.runInContext(code,context);run(src);
 return {run,$:id=>elements[id],requestCount:()=>requests,last:()=>last,exported:()=>exported,deny:()=>{status=401}};
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const x=setup();await flush();assert.equal(x.$("workspace").hidden,false);assert.equal(x.$("topMetrics").children.length,5);
 assert.match(x.$("scopeCaption").textContent,/All employees/);
 x.$("financeTab").onclick();assert.equal(x.$("finance").hidden,false);assert.equal(x.$("overview").hidden,true);
 x.$("opsTab").onclick();assert.equal(x.$("ops").hidden,false);assert.match(x.$("upcomingNote").textContent,/All 1/);
 x.$("employee").value="1";x.$("destination").value="Goa";x.$("employee").dispatch("change");assert.equal(x.$("export").disabled,true);
 await x.run("load()");assert.equal(x.last().searchParams.get("employee"),"1");assert.equal(x.last().searchParams.get("destination"),"Goa");assert.equal(x.$("export").disabled,false);
 x.$("export").onclick();const exported=x.exported();assert.match(exported.name,/\.xlsx$/);assert.equal(exported.sheets.length,10);assert.equal(exported.sheets[2].rows[0][1],"=1+1");assert.equal(exported.sheets[2].rows[0].at(-1),107000);assert.equal(exported.bytes[0],80);
 if(process.argv[2])fs.writeFileSync(process.argv[2],Buffer.from(exported.bytes));
 x.deny();await x.run("load()");assert.equal(x.$("workspace").hidden,true);assert.equal(x.$("controls").hidden,true);assert.equal(x.$("topMetrics").children.length,0);assert.match(x.$("message").textContent,/Session expired/);assert.equal(x.$("export").disabled,true);
 const noAuth=setup({missing:true});await flush();assert.equal(noAuth.requestCount(),0);assert.equal(noAuth.$("workspace").hidden,true);
 const empty=setup({empty:true});await flush();assert.equal(empty.$("workspace").hidden,false);assert.equal(empty.$("conversion").textContent,"No new leads in this period.");empty.$("export").onclick();assert.ok(empty.exported().bytes.length>1000);
 console.log("PASS: report filters, tab navigation, data display, empty reports, session cleanup, XLSX export and formula-safe strings.");
})().catch(e=>{console.error(e);process.exitCode=1;});
