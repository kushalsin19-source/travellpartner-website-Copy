import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {crmReportsApi} from "../crm-reports-api.js";
const admin={sub:"admin"},employee={role:"employee",id:1,permissions:[]};
const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
const day=n=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
const utc=n=>day(n)+" 06:00:00";
const schema=name=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
function fixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE employee_accounts(id INTEGER PRIMARY KEY,name TEXT,active INTEGER);
 CREATE TABLE crm_leads(id INTEGER PRIMARY KEY,customer_name TEXT,destination TEXT,source TEXT,created_at TEXT,travel_date TEXT,assigned_employee_id INTEGER,status TEXT);
 CREATE TABLE crm_quotations(id INTEGER PRIMARY KEY,lead_id INTEGER,title TEXT,created_at TEXT);
 CREATE TABLE crm_quotation_versions(id INTEGER PRIMARY KEY,quotation_id INTEGER,version INTEGER,package_snapshot TEXT,created_at TEXT);
 CREATE TABLE crm_followups(id INTEGER PRIMARY KEY,lead_id INTEGER,due_at TEXT,status TEXT);
 INSERT INTO employee_accounts VALUES(1,'Alex',1),(2,'Casey',0);`);
 for(const f of ["crm-booking-schema.sql","crm-booking-test-mode.sql","crm-operations-schema.sql","crm-suppliers-schema.sql","crm-finance-schema.sql"])sql.exec(schema(f));
 const lead=(id,dest,employee,created,status,source="manual",travel=day(2))=>sql.prepare("INSERT INTO crm_leads VALUES(?,?,?,?,?,?,?,?)").run(id,"Private guest "+id,dest,source,created,travel,employee,status);
 const quote=(id,leadId,created,snapshot={pricing:{gst_minor:500,tcs_minor:200,subtotal_minor:10500}},version=1)=>{if(version===1)sql.prepare("INSERT INTO crm_quotations VALUES(?,?,?,?)").run(leadId,leadId,"Quote",created);sql.prepare("INSERT INTO crm_quotation_versions VALUES(?,?,?,?,?)").run(id,leadId,version,JSON.stringify(snapshot),created)};
 const booking=(id,confirmed,isTest=0,code=confirmed?"TP-BK-"+id:null,version=id)=>sql.prepare("INSERT INTO crm_booking_cases(id,lead_id,quotation_version_id,total_minor,advance_required_minor,accepted_by,acceptance_note,accepted_at,confirmed_at,booking_code,is_test) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id,id,version,10700,1000,"admin","test",utc(-15),confirmed,code,isTest);
 const payment=(id,caseId,amount,status,date=today)=>sql.prepare("INSERT INTO crm_booking_payments(id,case_id,amount_minor,mode,transaction_reference,paid_on,submitted_by,status,reviewed_by,reviewed_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,caseId,amount,"bank_transfer","TEST-"+id,date,"admin",status,status==="pending"?null:"admin",status==="pending"?null:utc(-1));
 lead(1,"Goa",1,utc(-2),"confirmed","website");quote(1,1,utc(-2));quote(11,1,utc(-1),undefined,2);booking(1,utc(-1));payment(1,1,4000,"verified");payment(2,1,500,"pending");payment(3,1,1000,"rejected");
 lead(2,"goa",1,utc(-30),"confirmed");quote(2,2,utc(-30));booking(2,utc(-20));payment(4,2,3000,"verified",day(-20));payment(5,2,1000,"verified");
 lead(3,"Bali",2,utc(-2),"confirmed");quote(3,3,utc(-2));booking(3,utc(-1),1,"TP-TEST-3");payment(6,3,10000,"verified");
 lead(4,"Bali",2,utc(-2),"new");quote(4,4,utc(-2));booking(4,null);payment(7,4,700,"verified");
 lead(5,"Bali",null,utc(-2),"lost","phone");
 lead(6,"Goa",1,day(-3)+" 20:00:00","new","website"); // IST day -2
 lead(7,"Goa",1,utc(-2),"quotation_shared");quote(7,7,utc(-2));booking(7,null,1);
 lead(8,"Bali",2,utc(-2),"confirmed");quote(8,8,utc(-2),{});booking(8,utc(-1));payment(8,8,5000,"verified",day(-1));
 lead(9,null,null,utc(-2),"confirmed");quote(9,9,utc(-2));booking(9,utc(-1),0,"TP-TEST-legacy");
 const tasks=JSON.stringify({hotels:{status:"done"},transport:{status:"done"},driver:{status:"not_applicable"},vouchers:{status:"done"},briefing:{status:"done"},departure:{status:"pending"},completion:{status:"pending"},feedback:{status:"pending"}});
 sql.prepare("INSERT INTO crm_booking_operations(case_id,start_date,end_date,tasks_json,updated_by) VALUES(?,?,?,?,?)").run(1,day(3),day(7),tasks,"admin");
 sql.prepare("INSERT INTO crm_booking_operations(case_id,start_date,end_date,tasks_json,updated_by) VALUES(?,?,?,?,?)").run(2,"","",JSON.stringify({}),"admin");
 sql.exec(`INSERT INTO crm_suppliers(id,name,supplier_type) VALUES(1,'Example','DMC');
 INSERT INTO crm_supplier_services(id,case_id,supplier_id,service_type,description,cost_minor,status) VALUES
 (1,1,1,'DMC package','service',6000,'confirmed'),(2,2,1,'DMC package','old',5000,'planned'),(3,1,1,'DMC package','void',99999,'voided'),
 (4,3,1,'DMC package','test',99999,'confirmed'),(5,8,1,'DMC package','unknown tax',3000,'confirmed');
 INSERT INTO crm_supplier_costing_reviews(case_id,reviewed,reviewed_by) VALUES(1,1,'admin'),(8,1,'admin');`);
 const install=(id,service,amt,due,voided=null)=>sql.prepare("INSERT INTO crm_supplier_installments(id,service_id,label,due_date,amount_minor,voided_at) VALUES(?,?,?,?,?,?)").run(id,service,"installment",due,amt,voided);
 install(1,1,3000,day(-1));install(2,1,2000,day(3));install(3,1,1000,day(2),utc(-1));install(4,2,2500,day(2));install(5,3,1000,day(2));install(6,4,1000,day(2));install(7,5,3000,day(20));
 const pay=(id,inst,amount,date=today,voided=null)=>sql.prepare("INSERT INTO crm_supplier_payments(id,installment_id,amount_minor,paid_on,mode,reference,created_by,voided_at) VALUES(?,?,?,?,?,?,?,?)").run(id,inst,amount,date,"bank_transfer","SYNTH-"+id,"admin",voided);
 pay(1,1,2000);pay(2,1,1000,today,utc(-1));pay(3,4,1000,day(-20));pay(4,3,1000);pay(5,5,1000);pay(6,6,1000);
 sql.prepare("INSERT INTO crm_followups VALUES(?,?,?,?)").run(1,1,day(-3)+"T10:00:00Z","pending");
 sql.prepare("INSERT INTO crm_followups VALUES(?,?,?,?)").run(2,6,new Date().toISOString(),"pending");
 sql.prepare("INSERT INTO crm_followups VALUES(?,?,?,?)").run(3,3,day(-3)+"T10:00:00Z","pending");
 sql.prepare("INSERT INTO crm_followups VALUES(?,?,?,?)").run(4,2,day(-3)+"T10:00:00Z","completed");
 class Statement{constructor(q,args=[]){this.q=q;this.args=args}bind(...args){return new Statement(this.q,args)}}
 let batches=0;
 const db={prepare:q=>new Statement(q),async batch(stmts){batches++;return stmts.map(s=>{assert.match(s.q,/^(WITH|SELECT)/);assert.ok((s.q.match(/\b(?:UNION(?: ALL)?|INTERSECT|EXCEPT)\b/gi)||[]).length<=4,"D1 compound SELECT term limit exceeded");return {results:sql.prepare(s.q).all(...s.args)}})}};
 const call=async(query="",identity=admin,role="admin",method="GET")=>{
  const res=await crmReportsApi(new Request("https://test.invalid/api/"+role+"/crm/reports?from="+day(-2)+"&to="+today+query,{method}),{DB:db},identity);
  return {status:res.status,data:await res.json()};
 };
 return {sql,db,call,batches:()=>batches};
}
test("reports reconcile period events, lead cohorts, India day boundary and all test exclusions",async()=>{
 const {call}=fixture();const {status,data:d}=await call();assert.equal(status,200,JSON.stringify(d));const s=d.sales.summary;
 assert.equal(s.new_leads,5);assert.equal(s.cohort_quoted,3);assert.equal(s.cohort_booked,2);assert.equal(s.cohort_conversion,40);
 assert.equal(s.quotations,3);assert.equal(s.quote_versions,4);assert.equal(s.quoted_leads,3);assert.equal(s.bookings,2);assert.equal(s.booking_value_minor,21400);assert.equal(s.cohort_lost,1);
 assert.equal(s.open_leads,2);assert.equal(d.sales.by_destination.length,2);assert.equal(d.sales.by_destination.find(x=>x.label.toLowerCase()==="goa").new_leads,2);
 for(const [trend,key] of [["leads","new_leads"],["bookings","bookings"],["quote_versions","quote_versions"],["booking_value_minor","booking_value_minor"]])assert.equal(d.trend.reduce((n,r)=>n+r[trend],0),s[key]);
 assert.equal(d.sales.statuses.reduce((n,r)=>n+r.leads,0),s.new_leads);
 assert.ok(!JSON.stringify(d).includes("Private guest"));assert.ok(!JSON.stringify(d).includes("TP-TEST"));
});
test("cash flow and current balances reconcile, voids and unknown tax excluded from reviewed contribution",async()=>{
 const {call}=fixture();const {status,data:d}=await call();assert.equal(status,200);const f=d.finance.summary;
 assert.equal(f.receipts_period_minor,10700);assert.equal(f.supplier_paid_period_minor,2000);
 assert.equal(f.confirmed_count,3);assert.equal(f.unconfirmed_count,1);assert.equal(f.confirmed_total_minor,32100);assert.equal(f.received_confirmed_minor,13000);assert.equal(f.customer_outstanding_minor,19100);
 assert.equal(f.unconfirmed_received_minor,700);assert.equal(f.pending_verification_minor,500);
 assert.equal(f.supplier_cost_minor,14000);assert.equal(f.supplier_paid_minor,3000);assert.equal(f.supplier_outstanding_minor,11000);
 assert.equal(f.supplier_overdue_minor,1000);assert.equal(f.supplier_due_minor,3500);assert.equal(f.supplier_unscheduled_minor,3500);
 assert.equal(f.reviewed_count,1);assert.equal(f.unknown_tax_count,1);assert.equal(f.draft_cost_count,1);assert.equal(f.reviewed_net_sales_minor,10000);assert.equal(f.reviewed_contribution_minor,4000);
 assert.equal(d.trend.reduce((n,r)=>n+r.receipts_minor,0),f.receipts_period_minor);
 assert.equal(d.trend.reduce((n,r)=>n+r.supplier_paid_minor,0),f.supplier_paid_period_minor);
});
test("current operations, pending tasks, followups and filters ignore creation window and respect employee/destination",async()=>{
 const {call}=fixture();const {data:d}=await call();
 assert.equal(d.operations.confirmed_trips,3);assert.equal(d.operations.departing_7,2);assert.equal(d.operations.departing_30,2);assert.equal(d.operations.undated,1);assert.equal(d.operations.ready,1);assert.equal(d.operations.pretrip_pending,2);assert.equal(d.operations.pending_hotels,2);assert.equal(d.followups.pending,2);assert.equal(d.operations.upcoming.length,2);
 const {data:x}=await call("&employee=1&destination=gOa");assert.equal(x.sales.summary.new_leads,2);assert.equal(x.finance.summary.confirmed_count,2);assert.equal(x.finance.summary.receipts_period_minor,5000);assert.equal(x.operations.undated,1);
 const {data:y}=await call("&employee=0");assert.equal(y.sales.summary.new_leads,1);assert.equal(y.sales.summary.bookings,0);assert.equal(y.finance.summary.confirmed_count,0);assert.equal(y.operations.confirmed_trips,0);
 const {data:z}=await call("&destination=Unknown");assert.equal(z.sales.summary.cohort_conversion,null);assert.equal(z.finance.summary.supplier_cost_minor,0);assert.deepEqual(z.trend,[]);
});
test("authorization, no mutations, strict parameter validation and unrelated route",async()=>{
 const {call,batches,sql}=fixture();const before=sql.prepare("SELECT * FROM crm_booking_cases").all();
 assert.equal((await call("",employee,"employee")).status,403);assert.equal((await call("",employee)).status,403);assert.equal((await call("",admin,"employee")).status,403);assert.equal((await call("",admin,"admin","POST")).status,405);
 assert.equal((await call("&employee=-1")).status,400);assert.equal((await call("&employee=1e0")).status,400);assert.equal(batches(),0);
 assert.equal(await crmReportsApi(new Request("https://test.invalid/api/admin/crm/leads"),{},admin),null);
 await call();assert.equal(batches(),1);assert.deepEqual(sql.prepare("SELECT * FROM crm_booking_cases").all(),before);
 const bad=await crmReportsApi(new Request("https://test.invalid/api/admin/crm/reports?from=2026-02-30&to="+today),{},admin);assert.equal(bad.status,400);
});
test("period confirmation activity is independent from new-lead conversion cohort",async()=>{
 const {call,sql}=fixture();
 sql.prepare("UPDATE crm_booking_cases SET confirmed_at=? WHERE id=2").run(utc(-1));
 const {status,data:d}=await call();assert.equal(status,200);
 assert.equal(d.sales.summary.new_leads,5);assert.equal(d.sales.summary.cohort_booked,2);assert.equal(d.sales.summary.cohort_conversion,40);
 assert.equal(d.sales.summary.bookings,3);assert.equal(d.sales.summary.booking_value_minor,32100);
 assert.equal(d.finance.summary.customer_outstanding_minor,19100);
});
test("non-integer JSON tax fields never produce a reviewed contribution",async()=>{
 const {call,sql}=fixture();
 sql.prepare("UPDATE crm_quotation_versions SET package_snapshot=? WHERE id=1").run(JSON.stringify({pricing:{gst_minor:true,tcs_minor:200,subtotal_minor:10500}}));
 const {status,data:d}=await call();assert.equal(status,200);
 assert.equal(d.finance.summary.reviewed_count,0);assert.equal(d.finance.summary.unknown_tax_count,2);
});
test("MIS reconciles recorded refunds, linked expenses and general expense scope",async()=>{
 const {call,sql}=fixture();
 sql.prepare("INSERT INTO crm_finance_refunds(case_id,payment_id,amount_minor,refunded_on,mode,reference,reason,recorded_by) VALUES(?,?,?,?,?,?,?,?)").run(1,1,500,today,"upi","SYN-REF","Example","admin");
 sql.prepare("INSERT INTO crm_finance_refunds(case_id,payment_id,amount_minor,refunded_on,mode,reference,reason,recorded_by) VALUES(?,?,?,?,?,?,?,?)").run(3,6,5000,today,"upi","TEST-REF","Example","admin");
 const add=(case_id,ref,amt)=>sql.prepare("INSERT INTO crm_finance_expenses(case_id,category,payee,description,amount_minor,paid_on,mode,reference,recorded_by) VALUES(?,?,?,?,?,?,?,?,?)").run(case_id,"Office","Demo","Example",amt,today,"cash",ref,"admin");
 add(null,"OFFICE",200);add(1,"BOOKING",300);add(3,"TEST",9999);
 const {data:d}=await call();assert.equal(d.finance.summary.refunds_period_minor,500);assert.equal(d.finance.summary.refunds_current_minor,500);assert.equal(d.finance.summary.expenses_period_minor,500);assert.equal(d.finance.summary.unallocated_expenses_period_minor,200);assert.equal(d.finance.summary.retained_current_minor,13200);assert.equal(d.finance.summary.refunded_review_count,1);assert.equal(d.finance.summary.reviewed_count,0);
 assert.equal(d.trend.reduce((n,r)=>n+r.refunds_minor,0),500);assert.equal(d.trend.reduce((n,r)=>n+r.expenses_minor,0),500);
 const {data:x}=await call("&employee=1");assert.equal(x.finance.summary.expenses_period_minor,300);assert.equal(x.finance.summary.unallocated_expenses_period_minor,0);assert.equal(x.finance.summary.refunds_period_minor,500);
});


test("daily trend remains complete for financial-only days, overlapping days and filtered views within D1 compound SELECT limit",async()=>{
 const {sql,db}=fixture(),refundDate=day(-8),expenseDate=day(-7);
 const refund=sql.prepare("INSERT INTO crm_finance_refunds(case_id,payment_id,amount_minor,refunded_on,mode,reference,reason,recorded_by,voided_at) VALUES(?,?,?,?,?,?,?,?,?)");
 refund.run(1,1,500,refundDate,"upi","DAILY-REF","Synthetic","admin",null);
 refund.run(1,1,900,expenseDate,"upi","VOID-REF","Synthetic","admin",utc(-1));
 const expense=sql.prepare("INSERT INTO crm_finance_expenses(case_id,category,payee,description,amount_minor,paid_on,mode,reference,recorded_by,voided_at) VALUES(?,?,?,?,?,?,?,?,?,?)");
 expense.run(null,"Office","Synthetic","General",200,expenseDate,"cash","GENERAL","admin",null);
 expense.run(1,"Office","Synthetic","Direct",300,today,"cash","DIRECT","admin",null);
 expense.run(3,"Office","Synthetic","Test",9999,expenseDate,"cash","TEST","admin",null);
 expense.run(1,"Office","Synthetic","Void",9999,expenseDate,"cash","VOID","admin",utc(-1));
 const call=async(filter="")=>{
  const res=await crmReportsApi(new Request("https://test.invalid/api/admin/crm/reports?from="+day(-10)+"&to="+today+filter),{DB:db},admin);
  const data=await res.json();assert.equal(res.status,200,JSON.stringify(data));return data;
 };
 const d=await call();
 const rowFor=day=>d.trend.find(r=>r.day===day);
 assert.deepEqual(rowFor(refundDate),{day:refundDate,leads:0,quote_versions:0,bookings:0,booking_value_minor:0,receipts_minor:0,supplier_paid_minor:0,refunds_minor:500,expenses_minor:0});
 assert.deepEqual(rowFor(expenseDate),{day:expenseDate,leads:0,quote_versions:0,bookings:0,booking_value_minor:0,receipts_minor:0,supplier_paid_minor:0,refunds_minor:0,expenses_minor:200});
 assert.equal(rowFor(today).expenses_minor,300);assert.ok(rowFor(today).receipts_minor>0);
 assert.deepEqual(d.trend.map(r=>r.day),[...new Set(d.trend.map(r=>r.day))].sort());
 for(const k of ["refunds","expenses"])assert.equal(d.trend.reduce((sum,r)=>sum+r[k+"_minor"],0),d.finance.summary[k+"_period_minor"]);
 const f=await call("&employee=1");assert.equal(f.trend.some(r=>r.day===expenseDate),false);assert.equal(f.trend.find(r=>r.day===refundDate).refunds_minor,500);assert.equal(f.trend.find(r=>r.day===today).expenses_minor,300);
 const empty=await call("&destination=Unknown");assert.deepEqual(empty.trend,[]);
});
