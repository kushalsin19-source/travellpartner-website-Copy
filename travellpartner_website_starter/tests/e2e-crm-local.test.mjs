import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../worker.js";

// All records in this test are synthetic, in memory; no network or production D1.
// Core CRM tables and enquiry capture trigger use live D1 schema supplied
// 2026-12-22; subsequent migrations are actual repository SQL files.
// destinations is a minimal fixture, not a production schema copy.
const schema=n=>readFileSync(new URL("../"+n, import.meta.url),"utf8");
const day=n=>new Date(Date.now()+19800000+n*86400000).toISOString().slice(0,10);
const today=day(0),start=day(-3),end=today;
const sql=new DatabaseSync(":memory:");
sql.exec("PRAGMA foreign_keys=ON");
sql.exec(schema("employee-schema.sql"));
sql.exec(schema("employee-login-limits.sql"));
sql.exec(`
CREATE TABLE enquiries (   id INTEGER PRIMARY KEY AUTOINCREMENT,   customer_name TEXT NOT NULL,   email TEXT,   phone TEXT,   destination TEXT,   travel_date TEXT,   travellers INTEGER,   message TEXT,   status TEXT DEFAULT 'new',   created_at TEXT DEFAULT CURRENT_TIMESTAMP );
CREATE TABLE site_settings (   id INTEGER PRIMARY KEY AUTOINCREMENT,   setting_key TEXT UNIQUE NOT NULL,   setting_value TEXT );
CREATE TABLE destinations(id INTEGER PRIMARY KEY,name TEXT);
INSERT INTO destinations VALUES(1,'Goa');
CREATE TABLE crm_leads (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 enquiry_id INTEGER UNIQUE REFERENCES enquiries(id),
 customer_name TEXT NOT NULL, email TEXT, phone TEXT, destination TEXT, travel_date TEXT, travellers INTEGER, message TEXT,
 source TEXT NOT NULL DEFAULT 'manual',
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','assigned','contacted','requirement_collected','quotation_shared','revision_requested','negotiation','confirmed','on_hold','lost','closed')),
 assigned_employee_id INTEGER REFERENCES employee_accounts(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER crm_capture_enquiry AFTER INSERT ON enquiries BEGIN
 INSERT INTO crm_leads(enquiry_id,customer_name,email,phone,destination,travel_date,travellers,message,source,status,created_at)
 VALUES(NEW.id,NEW.customer_name,NEW.email,NEW.phone,NEW.destination,NEW.travel_date,NEW.travellers,NEW.message,'website',CASE WHEN NEW.status='new' OR NEW.status IS NULL THEN 'new' ELSE 'closed' END,coalesce(NEW.created_at,CURRENT_TIMESTAMP)) ON CONFLICT(enquiry_id) DO NOTHING;
END;
CREATE TABLE crm_followups (
 id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES crm_leads(id), employee_id INTEGER REFERENCES employee_accounts(id), due_at TEXT NOT NULL, notes TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','cancelled')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT
);
CREATE TABLE crm_lead_activities (
 id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES crm_leads(id), actor TEXT NOT NULL, activity_type TEXT NOT NULL, notes TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE crm_lead_assignments (
 id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES crm_leads(id), employee_id INTEGER REFERENCES employee_accounts(id), actor TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE crm_lead_status_history (
 id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES crm_leads(id), old_status TEXT, new_status TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE crm_quotations (
 id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES crm_leads(id), title TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE crm_quotation_versions (
 id INTEGER PRIMARY KEY, quotation_id INTEGER NOT NULL REFERENCES crm_quotations(id), version INTEGER NOT NULL CHECK(version>0), revision_reason TEXT, package_snapshot TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'INR', selling_price_minor INTEGER NOT NULL CHECK(selling_price_minor>=0), status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','shared','revision_requested','superseded','accepted','rejected','expired')), created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(quotation_id,version), CHECK(version=1 OR length(trim(coalesce(revision_reason,'')))>0)
);
CREATE TABLE crm_quotation_shares (
 id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES crm_leads(id), channel TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE crm_quotation_share_items (
 share_id INTEGER NOT NULL REFERENCES crm_quotation_shares(id), version_id INTEGER NOT NULL REFERENCES crm_quotation_versions(id), PRIMARY KEY(share_id,version_id)
);
-- Existing indexes confirmed against production D1 on 2026-12-23.
CREATE INDEX crm_leads_owner_status ON crm_leads(assigned_employee_id,status);
CREATE INDEX crm_activities_lead ON crm_lead_activities(lead_id,created_at);
CREATE INDEX crm_followups_due ON crm_followups(employee_id,status,due_at);
CREATE INDEX crm_quotations_lead ON crm_quotations(lead_id);
`);
for(const f of ["crm-booking-schema.sql","crm-booking-test-mode.sql","crm-operations-schema.sql","crm-suppliers-schema.sql","crm-finance-schema.sql","crm-travel-documents-schema.sql"])sql.exec(schema(f));
if(process.env.TP_PERFORMANCE_PHASE1==="1")sql.exec(schema("crm-performance-phase1.sql"));
class Stmt{
 constructor(q,a=[]){this.q=q;this.a=a}
 bind(...a){return new Stmt(this.q,a)}
 stmt(){assert.ok(this.a.length<=100,"D1 bind limit");assert.ok((this.q.match(/\b(?:UNION(?: ALL)?|INTERSECT|EXCEPT)\b/gi)||[]).length<=4,"D1 compound SELECT limit");try{return sql.prepare(this.q)}catch(e){console.error("SQL PREPARE",e.message,this.q.slice(0,350));throw e}}
 async first(col){try{const r=this.stmt().get(...this.a)||null;return col?r?.[col]??null:r}catch(e){console.error("SQL FIRST",e.message);throw e}}
 async all(){try{return {results:this.stmt().all(...this.a)}}catch(e){console.error("SQL ALL",e.message);throw e}}
 async run(){try{const r=this.stmt().run(...this.a);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}catch(e){console.error("SQL RUN",e.message);throw e}}
}
const db={prepare:q=>new Stmt(q),async batch(stmts){sql.exec("BEGIN");try{const r=[];for(const s of stmts)r.push(/^(SELECT|WITH)/i.test(s.q.trim())?await s.all():await s.run());sql.exec("COMMIT");return r}catch(e){sql.exec("ROLLBACK");throw e}}};
const env={DB:db,ADMIN_EMAIL:"admin@example.invalid",ADMIN_PASSWORD:"LOCAL ONLY PASSWORD",SESSION_SECRET:"a".repeat(64),EMPLOYEE_SESSION_SECRET:"b".repeat(64),EMPLOYEE_PASSWORD_PEPPER:"c".repeat(64),EMPLOYEE_RATE_SECRET:"d".repeat(64)};
let checks=0;
async function call(path,method="GET",body,token,status=200){
 const headers={"Content-Type":"application/json","CF-Connecting-IP":"192.0.2.1","Origin":"https://admin.travellpartner.in"};
 if(token)headers.Authorization="Bearer "+token;
 const r=await worker.fetch(new Request("https://fixture.invalid/api/"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
 const d=await r.json();assert.equal(r.status,status,method+" "+path+" => "+JSON.stringify(d));checks++;return d;
}
const perms=["leads.view_assigned","leads.create","leads.edit_assigned","followups.manage_assigned","quotations.manage_assigned","bookings.manage_assigned","operations.manage_assigned","documents.manage_assigned","payments.record_assigned"];
let a,e,e2,emp,emp2,l,l2,c,c2,total,advance,v,fp,docPath,opPath;
const admin=(p,m,b,s=200)=>call("admin/"+p,m,b,a,s);
const employee=(p,m,b,s=200)=>call("employee/"+p,m,b,e,s);
const crm=(p,m,b,s)=>admin("crm/"+p,m,b,s);
const ec=(p,m,b,s)=>employee("crm/"+p,m,b,s);
const lp=()=> "leads/"+l;
const book=()=>lp()+"/booking";
const pay=(amount_minor,transaction_reference)=>({amount_minor,mode:"upi",transaction_reference,paid_on:today});
const review=(lead,id,b,s=200)=>crm("leads/"+lead+"/booking/payments/"+id+"/review","PUT",b,s);
const real={status:"verified",note:"In-memory QA receipt only",receipt_checked:true};
const simulated={status:"verified",note:"Test-mode QA",simulated:true};
const quote={destination:"Goa",duration:"3N / 4D",travel_date:start,land_selling_price_minor:10000000,flights:{mode:"none"},pricing:{gst_rate:5,discount_minor:0,tcs_type:"domestic"},accommodation:[{city:"Goa",hotel:"Synthetic Hotel",check_in:start,check_out:end,rooms:[{room_type:"Deluxe",meal_plan:"Breakfast",quantity:1,adults:2,children:0,extra_beds:0,children_without_bed:0}]}],transportation:[{service:"Airport pickup",mode:"Private",from:"Airport",to:"Synthetic Hotel",date:start,vehicle:"Sedan",pickup_time:"10:00"}],itinerary_days:[{date:start,title:"Arrival",description:"Airport transfer",meals:[],transfer:"Private"}]};
async function makeEmployee(n){
 const profile={name:"QA Employee "+n,email:"employee"+n+"@example.invalid",password:"Synthetic-first-Password!"};
 const id=(await admin("employees","POST",profile,201)).employee.id;
 await admin("employees/"+id+"/permissions","PUT",{permissions:perms});
 await call("employee/login","POST",{email:profile.email,password:profile.password},null,401);
 await admin("employees/"+id+"/status","PUT",{active:true});
 const first=await call("employee/login","POST",{email:profile.email,password:profile.password});assert.equal(first.must_change_password,true);
 await call("employee/crm/leads","GET",undefined,first.token,403);
 await call("employee/change-password","POST",{currentPassword:profile.password,newPassword:"Synthetic-new-Password!"},first.token);
 await call("employee/me","GET",undefined,first.token,401);
 const login=await call("employee/login","POST",{email:profile.email,password:"Synthetic-new-Password!"});assert.equal(login.must_change_password,false);
 return [id,login.token];
}
test("Complete Worker API journey, isolated synthetic CRM",async t=>{
 await t.test("1. Authentication and employee access",async()=>{
  await call("admin/crm/leads","GET",undefined,null,401);
  await call("auth/login","POST",{email:env.ADMIN_EMAIL,password:"wrong"},null,401);
  a=(await call("auth/login","POST",{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD})).token;
  [emp,e]=await makeEmployee(1);[emp2,e2]=await makeEmployee(2);
  await call("admin/crm/reports","GET",undefined,e,401);
  await call("admin/crm/profitability","GET",undefined,null,401);
  await call("admin/crm/profitability","GET",undefined,e,401);
  await call("employee/crm/profitability","GET",undefined,e,403);
  await call("employee/crm/leads","GET",undefined,a,401);
 });
 await t.test("2. Public enquiry, duplicate guard, lead ownership and status",async()=>{
  const enquiry=await call("public/enquiries","POST",{name:"QA Guest",phone:"0000000001",email:"guest@example.invalid",destination:"Goa",month:start,travellers:"2 adults",message:"Synthetic trip"},null,201);
  const lead=(await crm("leads")).leads.find(x=>x.enquiry_id===enquiry.enquiryId);assert.ok(lead);l=lead.id;
  assert.equal(lead.source,"website");assert.equal(lead.travellers,2);
  await crm("leads","POST",{customer_name:"Repeat",phone:"0000000001",destination:"Goa"},409);
  await crm(lp()+"/assignment","PUT",{employee_id:emp});
  assert.equal((await ec("leads")).leads.length,1);
  assert.equal((await call("employee/crm/leads","GET",undefined,e2)).leads.length,0);
  await call("employee/crm/"+lp()+"/activities","GET",undefined,e2,404);
  await ec(lp()+"/status","PUT",{status:"contacted"});
  await ec(lp()+"/activities","POST",{activity_type:"call",notes:"Local synthetic call"},201);
  l2=(await ec("leads","POST",{customer_name:"QA Dummy",email:"dummy@example.invalid",destination:"Goa",travel_date:start,travellers:2},201)).id;
 });
 await t.test("3. Follow-up scheduling, reassignment, reschedule and completion",async()=>{
  const f=(await ec(lp()+"/followups","POST",{due_at:new Date(Date.now()+86400000).toISOString(),notes:"Call back"},201)).id;
  await crm(lp()+"/assignment","PUT",{employee_id:emp2});
  await ec(lp()+"/followups","GET",undefined,404);
  assert.equal((await call("employee/crm/"+lp()+"/followups","GET",undefined,e2)).items[0].employee_id,emp2);
  await crm(lp()+"/assignment","PUT",{employee_id:emp});
  const due=new Date(Date.now()+172800000).toISOString();
  await ec(lp()+"/followups/"+f,"PUT",{action:"reschedule",due_at:due,reason:"Guest requested different time"});
  assert.equal((await ec(lp()+"/followups")).items[0].due_at,due);
  await ec(lp()+"/followups/"+f,"PUT",{status:"completed"});
  assert.equal((await ec(lp()+"/followups")).items[0].status,"completed");
  assert.equal((await ec(lp()+"/activities")).items.length,2);
 });
 await t.test("4. Quotation pricing, version history and acceptance",async()=>{
  await crm("payment-settings","PUT",{beneficiary:"QA ONLY",bank_name:"Synthetic",account_number:"0000000000",ifsc:"TEST0000000",branch:"QA",upi_id:"",instructions:"Do not pay",advance_percent:25});
  await crm("company-information","PUT",{name:"Travellpartner QA",phone:"0000000000",email:"qa@example.invalid",website:"https://example.invalid"});
  const context=lp()+"/quotations/context";
  assert.deepEqual((await ec(context)).settings,{advance_percent:25});
  await call("employee/crm/"+context,"GET",undefined,e2,404);
  await ec(context,"PUT",{advance_percent:99},405);
  await call("employee/crm/payment-settings","GET",undefined,e,404);
  await call("admin/crm/payment-settings","GET",undefined,e,401);
  const q=(await ec(lp()+"/quotations","POST",{title:"Goa QA"},201)).id;
  const p=lp()+"/quotations/"+q+"/versions";
  await call("employee/crm/"+p,"GET",undefined,e2,404);
  await call("employee/crm/"+p,"POST",{base_version:0,package_snapshot:quote},e2,404);
  // Employee 2 temporarily owns this lead but lacks quotation permission.
  await crm(lp()+"/assignment","PUT",{employee_id:emp2});
  await admin("employees/"+emp2+"/permissions","PUT",{permissions:perms.filter(x=>x!=="quotations.manage_assigned")});
  e2=(await call("employee/login","POST",{email:"employee2@example.invalid",password:"Synthetic-new-Password!"})).token;
  await call("employee/crm/"+context,"GET",undefined,e2,403);
  await call("employee/crm/"+p,"GET",undefined,e2,403);
  await call("employee/crm/"+lp()+"/quotations","POST",{title:"Forbidden"},e2,403);
  await admin("employees/"+emp2+"/permissions","PUT",{permissions:perms});
  e2=(await call("employee/login","POST",{email:"employee2@example.invalid",password:"Synthetic-new-Password!"})).token;
  await crm(lp()+"/assignment","PUT",{employee_id:emp});
  await call("employee/crm/"+context,"GET",undefined,e2,404);
  const v1=await ec(p,"POST",{base_version:0,package_snapshot:quote},201);
  assert.equal(v1.selling_price_minor,10500000);
  v=await ec(p,"POST",{base_version:1,revision_reason:"QA discount",package_snapshot:{...quote,pricing:{...quote.pricing,discount_minor:1000000}}},201);
  total=9450000;advance=2362500;assert.equal(v.selling_price_minor,total);
  const versions=(await ec(p)).items;assert.equal(versions.length,2);assert.equal(versions[1].package_snapshot.payment.advance_minor,advance);assert.equal(versions[1].package_snapshot.pricing.tcs_minor,0);
  await ec(p,"POST",{base_version:1,revision_reason:"stale",package_snapshot:quote},409);
  await ec(book(),"POST",{version_id:v.id,acceptance_note:"In-memory QA acceptance"},201);
  await ec(p,"POST",{base_version:2,revision_reason:"after acceptance",package_snapshot:quote},409);
  c=(await ec(book())).booking.id;
  assert.equal((await ec(book())).booking.booking_code,null);
  assert.equal((await crm("operations")).bookings.length,0);
  await ec(book(),"POST",{version_id:v.id,acceptance_note:"Duplicate"},409);
 });
 await t.test("5. Advance verification, pending/duplicate guard, confirmed booking",async()=>{
  await ec(book()+"/payments","POST",pay(1000000,"SYN-QA-1"),201);
  fp=(await ec(book())).payments[0].id;
  await ec(book()+"/payments","POST",pay(1000000,"SYN-QA-1"),409);
  assert.equal((await ec(book())).booking.received_minor,0);
  await review(l,fp,simulated,400);
  assert.equal((await review(l,fp,real)).booking_confirmed,false);
  assert.equal((await ec(book())).booking.booking_code,null);
  await ec(book()+"/payments","POST",pay(advance-1000000,"SYN-QA-2"),201);
  const p2=(await ec(book())).payments[0].id;
  assert.equal((await review(l,p2,real)).booking_confirmed,true);
  const b=(await ec(book())).booking;assert.match(b.booking_code,/^TP-BK-/);assert.equal(b.received_minor,advance);assert.equal(b.balance_minor,total-advance);
  await review(l,p2,real,409);
  assert.equal((await crm("operations")).bookings.length,1);
 });
 await t.test("6. Test booking isolation",async()=>{
  const p="leads/"+l2,qp=p+"/quotations",q=(await ec(qp,"POST",{title:"Dummy quote"},201)).id;
  const ver=await ec(qp+"/"+q+"/versions","POST",{base_version:0,package_snapshot:quote},201);
  await ec(p+"/booking","POST",{version_id:ver.id,acceptance_note:"Dummy only"},201);
  await crm(p+"/booking/test-mode","PUT",{});
  const b=(await ec(p+"/booking")).booking;c2=b.id;
  await ec(p+"/booking/payments","POST",pay(b.advance_required_minor,"SYN-DUMMY-1"),201);
  const id=(await ec(p+"/booking")).payments[0].id;
  await review(l2,id,real,400);
  await review(l2,id,simulated);
  assert.match((await ec(p+"/booking")).booking.booking_code,/^TP-TEST-/);
  assert.equal((await crm("bookings?mode=test")).bookings.length,1);
  assert.equal((await crm("bookings")).bookings.length,1);
  for(const p of ["operations/","supplier-bookings/","accounts/cases/","travel-documents/"])await crm(p+c2,"GET",undefined,404);
 });
 await t.test("7. Supplier cost, installment and payment reconciliation",async()=>{
  const p="supplier-bookings/"+c;
  await crm("suppliers","POST",{name:"Synthetic DMC",supplier_type:"DMC",destinations:["Goa"],contact_person:"QA",phone:"",email:"",notes:"",active:1});
  const supplier=(await crm("suppliers")).suppliers[0].id;
  await crm(p+"/services","POST",{supplier_id:supplier,service_type:"DMC package",description:"Synthetic ground handling",confirmation_ref:"QA-REF",service_date:start,cost_minor:6000000,status:"confirmed",notes:""});
  const svc=(await crm(p)).services[0].id;
  const inst=p+"/services/"+svc+"/installments";
  await crm(inst,"POST",{label:"Advance",due_date:today,amount_minor:2000000});
  await crm(inst,"POST",{label:"Balance",due_date:day(5),amount_minor:4000000});
  const i=(await crm(p)).services[0].installments[0].id;
  await crm(inst+"/"+i+"/payments","POST",{amount_minor:1000000,paid_on:today,mode:"bank_transfer",reference:"QA-SUPPLIER-PAY",notes:"",already_paid:true});
  const b=(await crm(p)).booking;assert.equal(b.cost_minor,6000000);assert.equal(b.paid_minor,1000000);assert.equal(b.outstanding_minor,5000000);assert.equal(b.estimated_contribution_minor,3000000);
  await crm(p+"/review","PUT",{reviewed:1,cost_version:b.cost_version});
  assert.equal((await crm(p)).booking.costing_reviewed,1);
 });
 await t.test("8. Operations and voucher draft/final workflow",async()=>{
  opPath="operations/"+c;docPath="travel-documents/"+c;
  let op=(await ec(opPath)).operation;assert.equal(op.revision,0);
  op.start_date=start;op.end_date=end;op.tasks.hotels={status:"done",notes:"Synthetic confirmation"};await ec(opPath,"PUT",op);
  await ec(opPath,"PUT",op,409);
  const detail=await ec(docPath);const d=detail.seed;assert.equal(d.hotels[0].hotel,"Synthetic Hotel");
  d.hotels[0].reference="SYN-HTL";d.transport[0].reference="SYN-TRANSFER";d.transport[0].contact="Synthetic driver contact";
  await ec(docPath,"POST",{document:d,base_revision:0,status:"draft",reason:"",review_confirmed:false},201);
  await ec(docPath,"POST",{document:d,base_revision:1,status:"final",reason:"QA review",review_confirmed:false},400);
  await ec(docPath,"POST",{document:d,base_revision:1,status:"final",reason:"QA review",review_confirmed:true},201);
  const final=await ec(docPath+"/revisions/2");assert.equal(final.document.status,"final");assert.equal(final.is_latest,true);
  assert.doesNotMatch(JSON.stringify(final),/account_number|cost_minor|selling_price_minor/);
  assert.equal((await ec(docPath+"/revisions/1")).is_latest,false);
  op=(await ec(opPath)).operation;assert.equal(op.tasks.vouchers.status,"pending");
  for(const k of Object.keys(op.tasks))op.tasks[k]={status:"done",notes:"Synthetic only, no guest communication"};
  await ec(opPath,"PUT",op);assert.equal((await ec(opPath)).operation.stage,"completed");
 });
 await t.test("9. Finance and MIS totals, refunds, expenses, invoice draft",async()=>{
  const p="accounts/cases/"+c;
  await crm(p+"/invoice","POST",{billing_name:"Synthetic guest",billing_address:"Synthetic address"});
  const invoice=(await crm(p)).invoice;assert.equal(invoice.snapshot.total_minor,total);
  await crm("accounts/expenses","POST",{case_id:c,category:"Bank / payment fees",payee:"Synthetic vendor",description:"QA fee",amount_minor:50000,paid_on:today,mode:"bank_transfer",reference:"QA-EXP",already_paid:true,not_supplier:true});
  const query="?from="+day(-1)+"&to="+today;
  const mis=await crm("reports"+query);assert.equal(mis.sales.summary.bookings,1);assert.equal(mis.sales.summary.booking_value_minor,total);assert.equal(mis.finance.summary.receipts_period_minor,advance);assert.equal(mis.finance.summary.supplier_paid_period_minor,1000000);assert.equal(mis.finance.summary.reviewed_contribution_minor,3000000);
  const profit=await crm("profitability"+query+"&basis=completed");assert.equal(profit.confirmed.count,1);assert.equal(profit.completed.count,1);assert.equal(profit.completed.reviewed_count,1);assert.equal(profit.completed.reviewed_gross_profit_minor,3000000);assert.equal(profit.completed.reviewed_contribution_minor,2950000);assert.equal(profit.estimated_operating_result_minor,2950000);assert.equal(profit.details.bookings[0].id,c);
  await crm(p+"/refunds","POST",{payment_id:fp,amount_minor:100000,refunded_on:today,mode:"upi",reference:"QA-REFUND",reason:"Local QA only",already_refunded:true});
  const fin=await crm("accounts"+query);assert.equal(fin.cash.receipts_minor,advance);assert.equal(fin.cash.supplier_paid_minor,1000000);assert.equal(fin.cash.expenses_minor,50000);assert.equal(fin.cash.refunds_minor,100000);assert.equal(fin.cash.net_movement_minor,advance-1000000-50000-100000);
  const afterProfit=await crm("profitability"+query+"&summary=1");assert.equal(afterProfit.completed.excluded_count,1);assert.equal(afterProfit.completed.reasons.refund,1);assert.equal(afterProfit.estimated_operating_result_minor,null);assert.equal(afterProfit.details,undefined);
  const after=await crm("reports"+query);assert.equal(after.finance.summary.refunds_period_minor,100000);assert.equal(after.finance.summary.retained_current_minor,advance-100000);assert.equal(after.finance.summary.reviewed_contribution_minor,0);assert.equal(after.operations.completed,1);
 });
 await t.test("10. Reassignment, disabled employee and data isolation",async()=>{
  await crm(lp()+"/assignment","PUT",{employee_id:emp2});
  await ec(opPath,"GET",undefined,404);
  await ec(docPath+"/revisions/2","GET",undefined,404);
  await call("employee/crm/"+docPath+"/revisions/2","GET",undefined,e2);
  await admin("employees/"+emp2+"/status","PUT",{active:false});
  await call("employee/crm/"+docPath+"/revisions/2","GET",undefined,e2,401);
  assert.equal(sql.prepare("PRAGMA foreign_key_check").all().length,0);
 });
 await t.test("11. International quotation, manual flights and configured tax arithmetic",async()=>{
  const lead=(await ec("leads","POST",{customer_name:"QA International",email:"international@example.invalid",destination:"Bali",travel_date:day(10),travellers:2},201)).id;
  const p="leads/"+lead+"/quotations",q=(await ec(p,"POST",{title:"International QA"},201)).id;
  const path=p+"/"+q+"/versions";
  const sector=(from,to,dayn,flight)=>({airline:"Synthetic Airline",flight_number:flight,from,to,departure:day(dayn)+"T09:00:00+05:30",arrival:day(dayn)+"T18:00:00+05:30"});
  const international={destination:"Bali",duration:"5N / 6D",travel_date:day(10),land_selling_price_minor:8000000,flights:{mode:"round_trip",sectors:[sector("DEL","DPS",10,"QA100"),sector("DPS","DEL",15,"QA101")],fares:{adult:{count:2,price_minor:2500000}}},pricing:{gst_rate:5,discount_minor:0,tcs_type:"overseas_tour"}};
  await ec(path,"POST",{base_version:0,package_snapshot:{...international,flights:{...international.flights,sectors:[{...international.flights.sectors[0],arrival:day(10)+"T08:00:00+05:30"}]}}},400);
  const v=await ec(path,"POST",{base_version:0,package_snapshot:international},201);
  const p1=(await ec(path)).items[0].package_snapshot;
  assert.equal(p1.flights.sectors.length,2);assert.equal(p1.pricing.flight_minor,5000000);
  assert.equal(p1.pricing.gst_minor,400000);assert.equal(p1.pricing.tcs_minor,268000);
  assert.equal(v.selling_price_minor,13668000);
 });
 await t.test("12. Live D1 enquiry trigger schema and constraints",()=>{
  // Exercise the actual schema without polluting the integrated fixture.
  sql.exec("SAVEPOINT trigger_check");
  try{
   const insert=sql.prepare("INSERT INTO enquiries(customer_name,status,created_at) VALUES(?,?,?) RETURNING id");
   for(const [status,expected,date] of [["new","new","2026-12-01 12:34:56"],[null,"new",null],["closed","closed","2026-12-02 12:34:56"]]){
    const enquiryId=insert.get("Synthetic Trigger Check",status,date).id;
    const lead=sql.prepare("SELECT * FROM crm_leads WHERE enquiry_id=?").get(enquiryId);
    assert.equal(lead.status,expected);assert.equal(lead.source,"website");
    if(date)assert.equal(lead.created_at,date);else assert.ok(lead.created_at);
    assert.equal(sql.prepare("SELECT count(*) AS n FROM crm_leads WHERE enquiry_id=?").get(enquiryId).n,1);
   }
   assert.throws(()=>sql.exec("UPDATE crm_leads SET status='invalid'"),/CHECK constraint failed/);
   assert.throws(()=>sql.exec("INSERT INTO crm_followups(lead_id,due_at,status) VALUES("+l+",'2027-01-01','invalid')"),/CHECK constraint failed/);
  } finally {sql.exec("ROLLBACK TO trigger_check; RELEASE trigger_check");}
 });
 await t.test("13. Travel date mismatches rejected on save and legacy booking acceptance",async()=>{
  const lead=(await ec("leads","POST",{customer_name:"QA Date Check",email:"dates@example.invalid",destination:"Bali",travel_date:day(10),travellers:2},201)).id;
  const path="leads/"+lead+"/quotations",qid=(await ec(path,"POST",{title:"Bali date consistency"},201)).id;
  const versions=path+"/"+qid+"/versions";
  const localFlight=(from,to,departure,arrival,flight_number)=>({from,to,departure,arrival,flight_number,airline:"Synthetic airline"});
  const dated=(date,title)=>({date,title,description:"Synthetic itinerary",meals:[],transfer:"Private"});
  const invalid={...quote,destination:"Bali",duration:"5N6D",travel_date:day(10),flights:{mode:"round_trip",sectors:[
   localFlight("DEL","DPS",day(10)+"T22:00:00+05:30",day(11)+"T06:00:00+08:00","QA001"),
   localFlight("DPS","DEL",day(14)+"T10:00:00+08:00",day(14)+"T15:00:00+05:30","QA002")],fares:{adult:{count:2,price_minor:2500000}}},
   accommodation:[{...quote.accommodation[0],city:"Bali",check_in:day(10),check_out:day(15)}],
   itinerary_days:[dated(day(10),"Arrival at Bali Airport"),dated(day(15),"Check out and transfer to airport")],transportation:[]};
  const rejected=await ec(versions,"POST",{base_version:0,package_snapshot:invalid},400);
  assert.match(rejected.message,/Travel date consistency check/);assert.equal((await ec(versions)).items.length,0);
  const valid={...invalid,duration:"3N4D",accommodation:[{...invalid.accommodation[0],check_in:day(11),check_out:day(14)}],itinerary_days:[dated(day(11),"Arrival at Bali Airport"),dated(day(12),"Leisure"),dated(day(13),"Sightseeing"),dated(day(14),"Check out and transfer to airport")]};
  const v=await ec(versions,"POST",{base_version:0,package_snapshot:valid},201);
  const stored=(await ec(versions)).items[0].package_snapshot;
  // Emulate an inconsistent legacy snapshot predating the new validator,
  // inside the in-memory fixture only. Booking must still be refused.
  sql.prepare("UPDATE crm_quotation_versions SET package_snapshot=? WHERE id=?").run(JSON.stringify({...stored,accommodation:invalid.accommodation,itinerary_days:invalid.itinerary_days}),v.id);
  const booking="leads/"+lead+"/booking";
  const denied=await ec(booking,"POST",{version_id:v.id,acceptance_note:"Local QA only"},400);
  assert.match(denied.message,/Travel date consistency check/);assert.equal((await ec(booking)).booking,null);
  assert.equal((await ec(versions)).items[0].status,"draft");
  sql.prepare("UPDATE crm_quotation_versions SET package_snapshot=? WHERE id=?").run(JSON.stringify(stored),v.id);
  await ec(booking,"POST",{version_id:v.id,acceptance_note:"Valid synthetic QA only"},201);
 });
 await t.test("14. Guest breakdown and child/infant ages, migration, scope and atomic creation",async()=>{
  const before=sql.prepare("SELECT * FROM crm_leads ORDER BY id").all();
  const family={customer_name:"QA Family",email:"family@example.invalid",destination:"Bali",travel_date:day(30),adult_count:2,child_count:1,infant_count:1,child_ages:[6],infant_ages:[14]};
  const pending=await ec("leads","POST",family,503);assert.match(pending.message,/migration/);
  assert.deepEqual(sql.prepare("SELECT * FROM crm_leads ORDER BY id").all(),before);
  sql.exec(schema("crm-lead-guest-counts-schema.sql"));sql.exec(schema("crm-lead-guest-counts-schema.sql"));
  assert.deepEqual(sql.prepare("SELECT * FROM crm_leads ORDER BY id").all(),before);
  const legacy=(await crm("leads")).leads.find(x=>x.id===l);
  assert.equal(legacy.travellers,2);assert.equal(legacy.adult_count,null);
  const id=(await ec("leads","POST",{...family,travellers:4},201)).id;
  const own=(await ec("leads")).leads.find(x=>x.id===id);
  assert.equal(own.travellers,4);assert.equal(own.adult_count,2);assert.equal(own.child_count,1);assert.equal(own.infant_count,1);assert.deepEqual(own.child_ages,[6]);assert.deepEqual(own.infant_ages,[14]);
  const adminFamily=(await crm("leads","POST",{...family,customer_name:"Admin family",email:"family2@example.invalid",adult_count:2,child_count:2,infant_count:0,child_ages:[8,null],infant_ages:[]},201)).id;
  const fromAdmin=(await crm("leads")).leads.find(x=>x.id===adminFamily);
  assert.equal(fromAdmin.travellers,4);assert.equal(fromAdmin.child_count,2);assert.deepEqual(fromAdmin.child_ages,[8,null]);assert.deepEqual(fromAdmin.infant_ages,[]);
  assert.ok(!(await ec("leads")).leads.some(x=>x.id===adminFamily));
  const count=sql.prepare("SELECT COUNT(*) AS n FROM crm_leads").get().n;
  for(const invalid of [{adult_count:-1},{child_count:1.5},{infant_count:"1"},{travellers:5},{adult_count:10000},{adult_count:0,child_count:0,infant_count:0},{child_ages:[18]},{child_ages:[5,8]},{child_ages:["6"]},{infant_ages:[24]},{infant_ages:[1.2]},{child_ages:{age:5}}]){
   await ec("leads","POST",{...family,...invalid,confirm_repeat:true},400);
  }
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM crm_leads").get().n,count);
  sql.exec("CREATE TRIGGER guest_failure BEFORE INSERT ON crm_lead_guest_counts WHEN NEW.child_count=99 BEGIN SELECT RAISE(ABORT,'Local test forced guest insert rejection'); END;");
  await ec("leads","POST",{...family,child_count:99,child_ages:[],confirm_repeat:true},500);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM crm_leads").get().n,count);
  sql.exec("DROP TRIGGER guest_failure");
  sql.exec("CREATE TRIGGER guest_age_failure BEFORE INSERT ON crm_lead_guest_ages BEGIN SELECT RAISE(ABORT,'Local test forced age insert rejection'); END;");
  await ec("leads","POST",{...family,confirm_repeat:true},500);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM crm_leads").get().n,count);
  sql.exec("DROP TRIGGER guest_age_failure");
  const noAgeId=(await ec("leads","POST",{...family,email:"noage@example.invalid",child_ages:[],infant_ages:[]},201)).id;
  const noAge=(await ec("leads")).leads.find(x=>x.id===noAgeId);
  assert.equal(noAge.child_count,1);assert.equal(noAge.child_ages,null);assert.equal(noAge.infant_ages,null);
  assert.equal(sql.prepare("PRAGMA foreign_key_check").all().length,0);
 });
 await t.test("15. Destination required for every new enquiry and manual lead",async()=>{
  const count=table=>sql.prepare("SELECT COUNT(*) AS n FROM "+table).get().n;
  const before=[count("enquiries"),count("crm_leads")];
  const publicBase={name:"Destination QA",phone:"0000000951"};
  const manualBase={customer_name:"Destination QA",phone:"0000000952",confirm_repeat:true};
  for(const destination of [undefined,null,"","   ","Other"," OTHER destination ","Other (enter destination)","__other_destination__","Not decided","Anywhere","123","...",{},["Goa"]]){
   await call("public/enquiries","POST",{...publicBase,destination},null,400);
   await crm("leads","POST",{...manualBase,destination},400);
   await ec("leads","POST",{...manualBase,destination},400);
  }
  assert.deepEqual([count("enquiries"),count("crm_leads")],before);
  for(const destination of ["  Goa  ","Japan","Kashmir, Ladakh","दुबई"]){
   const res=await call("public/enquiries","POST",{...publicBase,destination},null,201);
   assert.equal(sql.prepare("SELECT destination FROM enquiries WHERE id=?").get(res.enquiryId).destination,destination.trim());
   assert.equal(sql.prepare("SELECT destination FROM crm_leads WHERE enquiry_id=?").get(res.enquiryId).destination,destination.trim());
   for(const create of [crm,ec]){
    const {id}=await create("leads","POST",{...manualBase,destination},201);
    assert.equal(sql.prepare("SELECT destination FROM crm_leads WHERE id=?").get(id).destination,destination.trim());
   }
  }
  assert.equal(count("enquiries"),before[0]+4);
  assert.equal(count("crm_leads"),before[1]+12);
 });

 await t.test("16. Independent grants: deny-by-default, new session after grants/revocation, company and assigned scopes",async()=>{
  const [staff,original]=await makeEmployee(3);
  let token=original;
  const login=async()=>{sql.exec("DELETE FROM employee_login_limits");return (await call("employee/login","POST",{email:"employee3@example.invalid",password:"Synthetic-new-Password!"})).token};
  const grant=async permissions=>{const prev=token;await admin("employees/"+staff+"/permissions","PUT",{permissions});await call("employee/me","GET",undefined,prev,401);token=await login();assert.deepEqual((await call("employee/me","GET",undefined,token)).employee.permissions.sort(),permissions.slice().sort());};
  const x=(p,m,b,status=200)=>call("employee/"+p,m,b,token,status),xc=(p,m,b,status=200)=>x("crm/"+p,m,b,status);
  await grant([]);
  for(const path of ["crm/leads","crm/quotation-leads","crm/followups","crm/bookings","crm/operations","crm/travel-documents","crm/suppliers","crm/supplier-bookings","crm/supplier-directory","crm/performance","crm/reports","crm/profitability","crm/finance/overview","crm/finance/refunds","crm/finance/expenses","crm/finance/invoices","packages","destinations"])await x(path,"GET",undefined,403);
  await x("crm/accounts","GET",undefined,403);
  await call("admin/employees","GET",undefined,token,401);
  await admin("employees/"+staff+"/permissions","PUT",{permissions:["finance.*"]},400);
  await grant(["quotations.manage_assigned"]);
  assert.equal((await xc("quotation-leads")).leads.length,0);
  await xc("leads","GET",undefined,403);
  await crm(lp()+"/assignment","PUT",{employee_id:staff});
  assert.equal((await xc("quotation-leads")).leads[0].id,l);
  await xc(lp()+"/quotations");
  await xc("leads/"+l2+"/quotations","GET",undefined,404);
  await grant(["operations.view_assigned"]);
  await xc(opPath);
  await xc(opPath,"PUT",{},403);
  await xc(docPath,"GET",undefined,403);
  await xc("bookings","GET",undefined,403);
  await grant(["documents.view_assigned"]);
  await xc(docPath);
  await xc(docPath,"POST",{},403);
  await xc(opPath,"GET",undefined,403);
  await grant(["bookings.view_assigned"]);
  assert.equal((await xc("bookings")).bookings.length,1);
  assert.deepEqual((await xc(book())).payments,[]);
  await xc(book(),"POST",{},403);
  await xc(book()+"/payments","POST",pay(1000,"DENIED"),403);
  await grant(["payments.view_assigned"]);
  assert.ok((await xc(book())).payments.length>0);
  await xc("leads/"+l2+"/booking","GET",undefined,404);
  await xc(book()+"/payments","POST",pay(1000,"DENIED"),403);
  await grant(["payments.record_company"]);
  await xc(book()+"/payments","POST",pay(10000,"STAFF-PAY-SELF"),201);
  let payId=(await xc(book())).payments[0].id;
  await xc(book()+"/payments/"+payId+"/review","PUT",real,403);
  await grant(["payments.verify_company"]);
  await xc(book()+"/payments/"+payId+"/review","PUT",real,409);
  await crm(book()+"/payments","POST",pay(20000,"STAFF-REVIEW"),201);
  payId=(await xc(book())).payments[0].id;
  await xc(book()+"/payments/"+payId+"/review","PUT",real);
  assert.equal(sql.prepare("SELECT reviewed_by FROM crm_booking_payments WHERE id=?").get(payId).reviewed_by,"employee:"+staff);
  await xc(book()+"/payments","POST",pay(1000,"DENIED"),403);
  await xc(book(),"POST",{},403);
  await grant(["payments.verify_assigned"]);
  await xc("leads/"+l2+"/booking/payments/1/review","PUT",real,404);
  await crm(lp()+"/assignment","PUT",{employee_id:emp});
  await xc(book()+"/payments/"+payId+"/review","PUT",real,404);
  await grant(["supplier_rates.view"]);
  const directory=(await xc("supplier-directory")).items;assert.ok(directory.length);assert.equal(directory[0].committed_minor,undefined);
  await xc("supplier-bookings","GET",undefined,403);
  await grant(["suppliers.view_company"]);
  let suppliers=(await xc("suppliers")).suppliers;assert.ok(suppliers.length);
  let ledger=(await xc("supplier-bookings/"+c));assert.equal(ledger.booking.estimated_contribution_minor,null);assert.equal(ledger.booking.total_minor,undefined);
  await xc("suppliers","POST",{},403);
  await grant(["suppliers.manage_company"]);
  await xc("suppliers","POST",{name:"Staff synthetic supplier",supplier_type:"DMC",destinations:["Goa"],contact_person:"",phone:"",email:"",notes:"",active:1});
  assert.equal(sql.prepare("SELECT actor FROM crm_supplier_audit ORDER BY id DESC").get().actor,"employee:"+staff);
  const service=ledger.services[0],inst=service.installments[0],paymentPath="supplier-bookings/"+c+"/services/"+service.id+"/installments/"+inst.id+"/payments";
  await xc(paymentPath,"POST",{amount_minor:10000,paid_on:today,mode:"upi",reference:"STAFF-SUPPLIER-PAY",notes:"",already_paid:true},403);
  await grant(["suppliers.payments_company"]);
  await xc(paymentPath,"POST",{amount_minor:10000,paid_on:today,mode:"upi",reference:"STAFF-SUPPLIER-PAY",notes:"",already_paid:true});
  const sp=sql.prepare("SELECT id,created_by FROM crm_supplier_payments WHERE reference='STAFF-SUPPLIER-PAY'").get();assert.equal(sp.created_by,"employee:"+staff);
  await xc(paymentPath+"/"+sp.id+"/void","PUT",{reason:"Synthetic correction"});
  assert.equal(sql.prepare("SELECT voided_by FROM crm_supplier_payments WHERE id=?").get(sp.id).voided_by,"employee:"+staff);
  await xc("suppliers","POST",{},403);
  await grant(["finance.overview_company"]);
  assert.ok((await xc("finance/overview")).cash);
  await xc("finance/expenses","GET",undefined,403);
  await xc("finance/refunds","GET",undefined,403);
  await xc("profitability","GET",undefined,403);
  await grant(["finance.expenses.view_company"]);
  assert.ok((await xc("finance/expenses")).items.length);
  await xc("finance/expenses","POST",{},403);
  await grant(["finance.expenses.manage_company"]);
  await xc("finance/expenses","POST",{case_id:c,category:"Office",payee:"Synthetic",description:"Audit actor",amount_minor:10000,paid_on:today,mode:"upi",reference:"STAFF-EXP",already_paid:true,not_supplier:true});
  const exp=sql.prepare("SELECT id,recorded_by FROM crm_finance_expenses WHERE reference='STAFF-EXP'").get();assert.equal(exp.recorded_by,"employee:"+staff);
  await xc("finance/expenses/"+exp.id+"/void","PUT",{reason:"Synthetic correction",correction_confirmed:true});
  assert.equal(sql.prepare("SELECT voided_by FROM crm_finance_expenses WHERE id=?").get(exp.id).voided_by,"employee:"+staff);
  await xc("finance/refunds","GET",undefined,403);
  await grant(["finance.refunds.view_company"]);
  assert.ok((await xc("finance/refunds")).items.length);
  assert.ok((await xc("finance/refunds/receipts")).items.length);
  await xc("finance/refunds/"+c,"POST",{},403);
  await grant(["finance.refunds.manage_company"]);
  await xc("finance/refunds/"+c,"POST",{payment_id:fp,amount_minor:5000,refunded_on:today,mode:"upi",reference:"STAFF-REF",reason:"Synthetic",already_refunded:true});
  const ref=sql.prepare("SELECT id,recorded_by FROM crm_finance_refunds WHERE reference='STAFF-REF'").get();assert.equal(ref.recorded_by,"employee:"+staff);
  await xc("finance/refunds/"+c+"/"+ref.id+"/void","PUT",{reason:"Synthetic correction",correction_confirmed:true});
  assert.equal(sql.prepare("SELECT voided_by FROM crm_finance_refunds WHERE id=?").get(ref.id).voided_by,"employee:"+staff);
  await xc("finance/expenses","GET",undefined,403);
  await grant(["finance.invoices.view_company"]);
  const invoices=(await xc("finance/invoices")).items;assert.equal(invoices[0].id,c);
  await xc("finance/invoices/"+c);
  await xc("finance/invoices/"+c,"PUT",{},403);
  await grant(["finance.invoices.manage_company"]);
  await xc("finance/invoices/"+c,"PUT",{billing_name:"Synthetic Staff QA",billing_address:"Synthetic QA",revision:invoices[0].revision});
  assert.equal(sql.prepare("SELECT actor FROM crm_finance_audit ORDER BY id DESC").get().actor,"employee:"+staff);
  const inv=(await xc("finance/invoices/"+c)).invoice;
  await xc("finance/invoices/"+c+"/register","PUT",{revision:inv.revision,external_reference:"SYN-INVOICE",external_issued_on:today,external_total_minor:total,issued_externally:true});
  const reg=(await xc("finance/invoices/"+c)).invoice;
  await xc("finance/invoices/"+c+"/clear-registration","PUT",{revision:reg.revision,reason:"Synthetic correction",correction_confirmed:true});
  await xc("finance/overview","GET",undefined,403);
  await grant(["reports.business_company"]);
  const business=await xc("reports");assert.ok(business.sales);assert.equal(business.finance,undefined);
  await xc("profitability","GET",undefined,403);
  await grant(["reports.financial_company"]);assert.ok((await xc("reports")).finance);
  await xc("profitability","GET",undefined,403);
  await grant(["finance.profitability_company"]);
  assert.ok((await xc("profitability")).details);
  await xc("reports","GET",undefined,403);
  await grant(["performance.view_own"]);
  assert.equal((await xc("performance")).bookings.confirmed_count,0);
  await xc("reports","GET",undefined,403);
  await grant(["leads.create"]);
  const own=(await xc("leads","POST",{customer_name:"Staff create only",phone:"0000003321",destination:"Goa"},201)).id;
  await xc("leads","GET",undefined,403);
  await grant(["leads.edit_assigned"]);
  assert.equal((await xc("leads")).leads[0].id,own);
  await xc("leads","POST",{customer_name:"Denied",phone:"0000003322",destination:"Goa"},403);
  await xc("leads/"+own+"/status","PUT",{status:"contacted"});
  // Catalogue uses explicit synthetic tables only; no real inventory.
  sql.exec("ALTER TABLE destinations ADD COLUMN slug TEXT; ALTER TABLE destinations ADD COLUMN description TEXT; ALTER TABLE destinations ADD COLUMN image_url TEXT; ALTER TABLE destinations ADD COLUMN status TEXT; ALTER TABLE destinations ADD COLUMN created_at TEXT; UPDATE destinations SET slug='goa',status='active'; CREATE TABLE packages(id INTEGER PRIMARY KEY,destination_id INTEGER REFERENCES destinations(id),title TEXT,slug TEXT,description TEXT,category TEXT,duration TEXT,price REAL,offer_price REAL,image_url TEXT,status TEXT); CREATE TABLE package_details(package_id INTEGER PRIMARY KEY REFERENCES packages(id),gallery TEXT,highlights TEXT,itinerary TEXT,hotels TEXT,inclusions TEXT,exclusions TEXT,faqs TEXT,payment_policy TEXT,cancellation_policy TEXT,seo_title TEXT,seo_description TEXT,featured INTEGER,updated_at TEXT)");
  await grant(["destinations.view"]);await x("destinations");await x("destinations","POST",{},403);
  await grant(["destinations.edit"]);const d=await x("destinations","POST",{name:"Synthetic QA",description:"Test destination"},201);await x("destinations/"+d.destinationId,"PUT",{name:"Synthetic QA Updated"});await x("destinations/"+d.destinationId+"/activate","POST",{},403);
  await grant(["destinations.publish"]);await x("destinations/"+d.destinationId+"/activate","POST",{});await x("destinations/"+d.destinationId,"PUT",{name:"Denied"},403);
  await grant(["packages.view"]);await x("packages");await x("packages","POST",{},403);
  await grant(["packages.edit"]);const packageBody={title:"Synthetic QA Package",destination:"Goa",duration:"3N/4D",category:"Domestic",price:29999,description:"Test only"};
  const pk=await x("packages","POST",packageBody);await x("packages/"+pk.packageId,"PUT",{...packageBody,price:30999});
  await x("packages","POST",{...packageBody,destination:"Unapproved Destination"},400);
  await x("packages/"+pk.packageId+"/details","PUT",{itinerary:["Arrival and hotel"],hotels:["Synthetic QA Hotel"],inclusions:["Breakfast"]});
  assert.deepEqual((await x("packages/"+pk.packageId+"/details")).details.hotels,["Synthetic QA Hotel"]);
  await x("packages/"+pk.packageId+"/approve","POST",{},403);await x("packages/"+pk.packageId,"DELETE",undefined,403);
  await grant(["packages.publish"]);await x("packages/"+pk.packageId+"/approve","POST",{});await x("packages/"+pk.packageId,"PUT",packageBody,403);
  const publicPackages=await call("public/packages");assert.ok(publicPackages.packages.some(p=>p.id===pk.packageId));
  assert.deepEqual((await call("public/packages/"+pk.packageId+"/details")).details.hotels,["Synthetic QA Hotel"]);
  await x("packages/"+pk.packageId+"/unpublish","POST",{});
  await grant(["bookings.manage_assigned"]);sql.exec(schema("employee-permission-upgrade.sql"));
  await call("employee/me","GET",undefined,token,401);token=await login();
  const migrated=(await call("employee/me","GET",undefined,token)).employee.permissions;
  assert.ok(migrated.includes("operations.manage_assigned")&&migrated.includes("documents.manage_assigned")&&migrated.includes("payments.view_assigned"));assert.ok(!migrated.some(p=>p.includes("company")));
  assert.equal(sql.prepare("PRAGMA foreign_key_check").all().length,0);
 });
 console.log("Worker API responses checked:",checks);
});


