import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {crmProfitabilityApi} from "../crm-profitability-api.js";
const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
const day=n=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
const utc=n=>day(n)+" 06:00:00";
function fixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE employee_accounts(id INTEGER PRIMARY KEY,name TEXT,active INTEGER);
 CREATE TABLE crm_leads(id INTEGER PRIMARY KEY,customer_name TEXT,destination TEXT,assigned_employee_id INTEGER,status TEXT);
 CREATE TABLE crm_quotations(id INTEGER PRIMARY KEY,lead_id INTEGER,title TEXT);
 CREATE TABLE crm_quotation_versions(id INTEGER PRIMARY KEY,quotation_id INTEGER,version INTEGER,package_snapshot TEXT,currency TEXT,selling_price_minor INTEGER);
 INSERT INTO employee_accounts VALUES(1,'Alex',1),(2,'Casey',1);`);
 for(const f of ["crm-booking-schema.sql","crm-booking-test-mode.sql","crm-operations-schema.sql","crm-suppliers-schema.sql","crm-finance-schema.sql"])sql.exec(readFileSync(new URL("../"+f,import.meta.url),"utf8"));
 sql.exec("INSERT INTO crm_suppliers(id,name,supplier_type) VALUES(1,'Synthetic DMC','DMC')");
 const booking=(id,{confirmed=utc(-2),dest="Goa",employee=1,total=10700,price=total,tax={gst_minor:500,tcs_minor:200,subtotal_minor:10500},currency="INR",test=0,code=confirmed?"TP-BK-"+id:null,cost=6000,reviewed=1,planned=false,end=null,complete=end!==null,direct=0,refund=0}={})=>{
  sql.prepare("INSERT INTO crm_leads VALUES(?,?,?,?,?)").run(id,"Private Guest "+id,dest,employee,"confirmed");
  sql.prepare("INSERT INTO crm_quotations VALUES(?,?,?)").run(id,id,"Quote");
  sql.prepare("INSERT INTO crm_quotation_versions VALUES(?,?,?,?,?,?)").run(id,id,1,JSON.stringify({pricing:tax}),currency,price);
  sql.prepare("INSERT INTO crm_booking_cases(id,lead_id,quotation_version_id,total_minor,advance_required_minor,accepted_by,acceptance_note,confirmed_at,booking_code,is_test) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,id,id,total,100,"admin","sample",confirmed,code,test);
  if(cost!==null)sql.prepare("INSERT INTO crm_supplier_services(case_id,supplier_id,service_type,description,cost_minor,status) VALUES(?,1,'DMC package','Sample',?,?)").run(id,cost,planned?"planned":"confirmed");
  if(reviewed)sql.prepare("INSERT INTO crm_supplier_costing_reviews(case_id,reviewed,reviewed_by) VALUES(?,1,'admin')").run(id);
  if(complete)sql.prepare("INSERT INTO crm_booking_operations(case_id,start_date,end_date,tasks_json,updated_by) VALUES(?,?,?,?,?)").run(id,day(-15),end??"",JSON.stringify({departure:{status:"done"},completion:{status:"done"}}),"admin");
  if(direct)expense(id,direct,"DIRECT-"+id,day(-40));
  if(refund){sql.prepare("INSERT INTO crm_booking_payments(id,case_id,amount_minor,mode,transaction_reference,paid_on,submitted_by,status,reviewed_by,reviewed_at) VALUES(?,?,?,'cash',?,?,'admin','verified','admin',?)").run(id,id,total,"SYN-PAY-"+id,day(-2),utc(-2));
  sql.prepare("INSERT INTO crm_finance_refunds(case_id,payment_id,amount_minor,refunded_on,mode,reference,reason,recorded_by) VALUES(?,?,?,?,'cash',?,'Sample','admin')").run(id,id,refund,today,"SYN-REF-"+id);}
 };
 const expense=(id,amt,ref,date=today,voided=null,category="Office")=>sql.prepare("INSERT INTO crm_finance_expenses(case_id,category,payee,description,amount_minor,paid_on,mode,reference,recorded_by,voided_at) VALUES(?,?,'Sample','Sample',?,?,'cash',?,'admin',?)").run(id,category,amt,date,ref,voided);
 class Statement{constructor(q,args=[]){this.q=q;this.args=args}bind(...args){return new Statement(this.q,args)}}
 let batches=0;
 const db={prepare:q=>new Statement(q),async batch(stmts){batches++;return stmts.map(s=>{assert.match(s.q,/^(WITH|SELECT)/);assert.ok((s.q.match(/\b(?:UNION(?: ALL)?|INTERSECT|EXCEPT)\b/gi)||[]).length<=4);return {results:sql.prepare(s.q).all(...s.args)}})}};
 const call=async ({from=day(-5),to=today,basis="confirmed",summary="0",identity={sub:"admin"},role="admin",method="GET"}={})=>{
  const res=await crmProfitabilityApi(new Request("https://test.invalid/api/"+role+"/crm/profitability?"+new URLSearchParams({from,to,basis,summary}),{method}),{DB:db},identity);
  return {status:res.status,data:await res.json()};
 };
 return {sql,booking,expense,call,db,batches:()=>batches};
}
function valid(result){assert.equal(result.status,200,JSON.stringify(result.data));return result.data;}
test("reviewed confirmed sales, costs and direct expenses are reconciled; test and unconfirmed cases excluded",async()=>{
 const f=fixture();f.booking(1,{direct:400});f.booking(2,{destination:"Bali",employee:2,cost:12000});f.booking(3,{test:1});f.booking(4,{code:"TP-TEST-4"});f.booking(5,{confirmed:null});
 f.sql.prepare("INSERT INTO crm_supplier_services(case_id,supplier_id,service_type,description,cost_minor,status) VALUES(1,1,'DMC','Void',999999,'voided')").run();
 f.expense(1,99999,"VOID-DIRECT",today,utc(-1));f.expense(null,300,"OVERHEAD");
 const d=valid(await f.call());
 assert.equal(d.confirmed.count,2);assert.equal(d.confirmed.reviewed_count,2);assert.equal(d.confirmed.reviewed_net_sales_minor,20000);assert.equal(d.confirmed.reviewed_supplier_cost_minor,18000);
 assert.equal(d.confirmed.reviewed_gross_profit_minor,2000);assert.equal(d.confirmed.reviewed_direct_expenses_minor,400);assert.equal(d.confirmed.reviewed_contribution_minor,1600);assert.equal(d.confirmed.gross_margin,10);assert.equal(d.confirmed.contribution_margin,8);
 assert.equal(d.general_expenses_minor,300);assert.equal(d.completed.count,0);assert.equal(d.estimated_operating_result_minor,-300);assert.equal(d.estimated_operating_margin,null);
 assert.equal(d.details.by_destination.length,1); // same default destination
 assert.equal(d.details.by_employee.length,2);
 assert.equal(d.details.bookings.find(b=>b.id===2).contribution_minor,-2000);
 assert.ok(!JSON.stringify(d).includes("Private Guest"));assert.ok(!JSON.stringify(d).includes("TP-TEST"));
});
test("trip return-date period separates old bookings from new, linked expenses counted once across dates, general expenses by paid date",async()=>{
 const f=fixture();f.booking(1,{confirmed:utc(-30),end:day(-2),direct:500});f.booking(2,{confirmed:utc(-2),end:day(-1),direct:300});f.booking(3,{confirmed:utc(-3),complete:false});
 f.expense(null,800,"GENERAL");f.expense(null,9999,"VOID",today,utc(-1));f.expense(null,9999,"OLD",day(-30));
 const d=valid(await f.call({basis:"completed"}));
 assert.equal(d.confirmed.count,2);assert.equal(d.completed.count,2);assert.equal(d.completed.reviewed_gross_profit_minor,8000);assert.equal(d.completed.reviewed_contribution_minor,7200);
 assert.equal(d.general_expenses_minor,800);assert.equal(d.estimated_operating_result_minor,6400);assert.equal(d.estimated_operating_margin,32);assert.equal(d.details.bookings.length,2);
 assert.equal(d.details.monthly.reduce((n,m)=>n+(m.estimated_operating_result_minor??0),0),6400);
 assert.equal(d.details.general_expense_categories[0].amount_minor,800);
});
test("incomplete and refunded bookings explicitly excluded; net estimate withheld if completed cohort is incomplete",async()=>{
 const f=fixture();f.booking(1,{end:day(-1)});f.booking(2,{end:day(-1),refund:500});f.booking(3,{end:day(-1),tax:{gst_minor:true,tcs_minor:200,subtotal_minor:10500}});f.booking(4,{end:day(-1),cost:null});f.booking(5,{end:day(-1),planned:true});f.booking(6,{end:day(-1),reviewed:0});f.booking(7,{end:day(-1),price:100});f.booking(8,{end:day(-1),currency:"USD"});f.expense(null,700,"OVERHEAD");
 const d=valid(await f.call({basis:"completed"}));assert.equal(d.completed.count,8);assert.equal(d.completed.reviewed_count,1);assert.equal(d.completed.excluded_count,7);assert.deepEqual(d.completed.reasons,{refund:1,tax:3,missing_cost:1,cost_review:2});
 assert.equal(d.completed.reviewed_contribution_minor,4000);assert.equal(d.completed.recorded_refunds_minor,500);assert.equal(d.estimated_operating_result_minor,null);
 assert.equal(d.details.bookings.find(x=>x.id===2).contribution_minor,null);
 assert.ok(d.details.monthly.some(m=>m.count>0&&m.estimated_operating_result_minor===null));
});
test("completed trip without a valid past return date is surfaced and prevents incomplete operating result",async()=>{
 const f=fixture();f.booking(1,{end:day(-1)});f.booking(2,{end:""});f.booking(3,{end:day(1)});f.booking(4,{end:"2026-02-30"});f.expense(null,100,"OVERHEAD");
 const d=valid(await f.call());assert.equal(d.undated_completed,3);assert.equal(d.completed.count,1);assert.equal(d.estimated_operating_result_minor,null);
});
test("no data is not a profit estimate; summary response omits booking details",async()=>{
 const f=fixture();const d=valid(await f.call({summary:"1"}));assert.equal(d.confirmed.count,0);assert.equal(d.completed.count,0);assert.equal(d.confirmed.gross_margin,null);assert.equal(d.estimated_operating_result_minor,null);assert.ok(!Object.hasOwn(d,"details"));
});
test("period boundaries are inclusive IST; employee grouping by id and destination case-insensitive",async()=>{
 const f=fixture();f.booking(1,{confirmed:day(-6)+" 20:00:00",dest:"Goa"});f.booking(2,{confirmed:utc(-5),dest:"goa",employee:null});f.booking(3,{confirmed:day(-6)+" 15:00:00",dest:"GOA"});
 const d=valid(await f.call());assert.equal(d.confirmed.count,2);assert.equal(d.details.by_destination.length,1);assert.equal(d.details.by_employee.length,2);
});
test("authorization, validation, read-only queries, no mutation",async()=>{
 const f=fixture();f.booking(1);const initial=f.sql.prepare("SELECT * FROM crm_booking_cases").all();
 assert.equal((await f.call({identity:{role:"employee"}})).status,403);assert.equal((await f.call({role:"employee"})).status,403);assert.equal((await f.call({identity:null})).status,403);assert.equal((await f.call({method:"POST"})).status,405);
 for(const args of [{basis:"other"},{summary:"2"},{from:"2026-02-30"},{to:day(1)},{from:day(-366)}])assert.equal((await f.call(args)).status,400);
 assert.equal(f.batches(),0);assert.equal(await crmProfitabilityApi(new Request("https://test.invalid/api/admin/crm/reports"),{},{}),null);
 valid(await f.call());assert.equal(f.batches(),1);assert.deepEqual(f.sql.prepare("SELECT * FROM crm_booking_cases").all(),initial);
});
