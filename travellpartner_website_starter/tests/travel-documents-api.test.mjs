import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {crmTravelDocumentsApi} from "../crm-travel-documents-api.js";
const admin={sub:"admin"},emp=id=>({role:"employee",id,must_change_password:false,permissions:["bookings.manage_assigned"]});
const schema=file=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
const start="2027-01-10",end="2027-01-13";
function fixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE employee_accounts(id INTEGER PRIMARY KEY,name TEXT);
 CREATE TABLE crm_leads(id INTEGER PRIMARY KEY,customer_name TEXT,destination TEXT,travel_date TEXT,travellers INTEGER,assigned_employee_id INTEGER);
 CREATE TABLE crm_quotations(id INTEGER PRIMARY KEY,lead_id INTEGER,title TEXT);
 CREATE TABLE crm_quotation_versions(id INTEGER PRIMARY KEY,quotation_id INTEGER,version INTEGER,package_snapshot TEXT);
 INSERT INTO employee_accounts VALUES(1,'Employee 1'),(2,'Employee 2');`);
 for(const file of ["crm-booking-schema.sql","crm-booking-test-mode.sql","crm-operations-schema.sql"])sql.exec(schema(file));
 const quote={destination:"Goa",travel_date:start,company_information:{name:"Travellpartner",phone:"Support 001",email:"support@example.invalid",website:"https://example.invalid",payment_settings:"PRIVATE-QR"},
  pricing:{total_minor:1000000},land_selling_price_minor:1000000,terms:"PRIVATE-TERMS",flights:{screenshot:"PRIVATE-FLIGHT"},
  accommodation:[{city:"Goa",hotel:"Example Hotel",check_in:start,check_out:end,rooms:[{room_type:"Deluxe",meal_plan:"Breakfast",quantity:1,adults:2}],notes:"PRIVATE-HOTEL-NOTE",supplier_cost:50000,images:["PRIVATE-IMAGE"]}],
  transportation:[{service:"Airport pickup",mode:"Private",date:start,from:"Airport",to:"Example Hotel",vehicle:"Sedan",pickup_time:"15:30",vehicles:1,notes:"PRIVATE-TRANSPORT-NOTE"},{service:"Other",mode:"Self-arranged",date:start,from:"X",to:"Y"}],
  itinerary_days:[{date:start,title:"Arrival",description:"Airport transfer",overnight:"Goa",meals:["Breakfast"],transfer:"Private",supplier_rate:90000}],
  itinerary:"legacy ignored"};
 const add=(id,assigned=1,isTest=0,confirmed=true,code=confirmed?"TP-BK-"+id:null,packageSnapshot=quote)=>{
  sql.prepare("INSERT INTO crm_leads VALUES(?,?,?,?,?,?)").run(id,"Guest "+id,"Goa",start,2,assigned);
  sql.prepare("INSERT INTO crm_quotations VALUES(?,?,?)").run(id,id,"Package");
  sql.prepare("INSERT INTO crm_quotation_versions VALUES(?,?,?,?)").run(id,id,2,JSON.stringify(packageSnapshot));
  sql.prepare("INSERT INTO crm_booking_cases(id,lead_id,quotation_version_id,total_minor,advance_required_minor,accepted_by,acceptance_note,confirmed_at,booking_code,is_test) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,id,id,1070000,100000,"admin","Synthetic",confirmed?"2026-12-22 10:00:00":null,code,isTest);
 };
 add(1);add(2,2);add(3,1,1);add(4,1,0,false);add(5,1,0,true,"TP-TEST-5");add(6,null,0,true,undefined,{destination:"Goa",itinerary:"Legacy itinerary"});
 sql.prepare("INSERT INTO crm_booking_operations(case_id,start_date,end_date,tasks_json,internal_notes,updated_by) VALUES(?,?,?,?,?,?)").run(1,start,end,"{}","PRIVATE-OPS","admin");
 const baseline=()=>["crm_leads","crm_booking_cases","crm_quotation_versions","crm_booking_operations"].map(t=>sql.prepare("SELECT * FROM "+t+" ORDER BY "+(t==="crm_booking_operations"?"case_id":"id")).all());
 const before=baseline();sql.exec(schema("crm-travel-documents-schema.sql"));sql.exec(schema("crm-travel-documents-schema.sql"));assert.deepEqual(baseline(),before);
 class Statement{
  constructor(q,a=[]){this.q=q;this.a=a}
  bind(...args){return new Statement(this.q,args)}
  async first(){return sql.prepare(this.q).get(...this.a)||null}
  async all(){return {results:sql.prepare(this.q).all(...this.a)}}
  async run(){if(db.beforeWrite){const hook=db.beforeWrite;db.beforeWrite=null;hook()}return {meta:{changes:Number(sql.prepare(this.q).run(...this.a).changes)}}}
 }
 const db={prepare:q=>new Statement(q),async batch(stmts){sql.exec("BEGIN");try{const out=[];for(const s of stmts)out.push(await s.all());sql.exec("COMMIT");return out}catch(e){sql.exec("ROLLBACK");throw e}}};
 const call=async(path="",method="GET",body,identity=admin,role=identity?.sub==="admin"?"admin":"employee")=>{
  const request=new Request("https://fixture.invalid/api/"+role+"/crm/travel-documents"+path,{method,body:body===undefined?undefined:JSON.stringify(body)});
  const res=await crmTravelDocumentsApi(request,{DB:db},identity);return {status:res.status,data:await res.json()};
 };
 async function draft(){const {data}=await call("/1");return data.seed||data.current.snapshot.document}
 async function ready(){const d=await draft();d.hotels[0].reference="HTL123";d.transport[0].contact="Guest pickup contact";d.activities=[{name:"Tour",date:start,time:"10:00",location:"Meet at hotel",reference:"ACT123",contact:"Tour contact",notes:"Bring ticket"}];return d}
 const payload=(document,base_revision=0,status="draft",reason=base_revision?"Updated confirmation":"")=>({document,base_revision,status,reason,review_confirmed:status==="final"});
 return {sql,db,call,draft,ready,payload,baseline,before};
}
test("idempotent migration, confirmed/test exclusion, scoped list and safe quote prefill; no writes on read",async()=>{
 const {call,sql,baseline,before}=fixture();
 assert.deepEqual((await call()).data.bookings.map(x=>x.id),[1,2,6]);assert.deepEqual((await call("","GET",undefined,emp(1))).data.bookings.map(x=>x.id),[1]);
 for(const id of [3,4,5])assert.equal((await call("/"+id)).status,404);
 assert.equal((await call("/2","GET",undefined,emp(1))).status,404);
 const {data:d}=await call("/1");assert.equal(d.booking.booking_code,"TP-BK-1");assert.equal(d.seed.start_date,start);assert.equal(d.seed.end_date,end);assert.match(d.seed.hotels[0].rooms,/Deluxe.*Breakfast/);assert.equal(d.seed.hotels[0].reference,"");assert.equal(d.seed.transport.length,1);assert.equal(d.seed.itinerary[0].title,"Arrival");
 assert.equal(d.seed.emergency_contact,"Support 001");assert.equal(d.seed.travellers,"2 traveller(s)");assert.doesNotMatch(JSON.stringify(d),/PRIVATE-|supplier_cost|supplier_rate|land_selling_price|pricing/);
 assert.equal((await call("/6")).data.seed.itinerary_text,"Legacy itinerary");
 assert.equal((await call("?q=Guest%202")).data.bookings.length,1);assert.equal((await call("?status=none")).data.bookings.length,3);
 assert.equal(sql.prepare("SELECT count(*) n FROM crm_travel_document_versions").get().n,0);assert.deepEqual(baseline(),before);
});
test("server authorization, wrong role, invalid inputs and no public endpoint",async()=>{
 const {call}=fixture();
 assert.equal((await call("","GET",undefined,null,"admin")).status,403);
 assert.equal((await call("","GET",undefined,{...emp(1),permissions:[]})).status,403);
 assert.equal((await call("","GET",undefined,{...emp(1),must_change_password:true})).status,403);
 assert.equal((await call("","GET",undefined,emp(1),"admin")).status,403);
 assert.equal((await call("","POST",{})).status,405);
 assert.equal((await call("?after=-1")).status,400);
 assert.equal(await crmTravelDocumentsApi(new Request("https://x/api/travel-documents"),{},null),null);
});
test("draft and final immutable revisions, verified staff review, allowlisted fields, historical watermark flag",async()=>{
 const {call,draft,ready,payload,sql,baseline,before}=fixture();
 const d=await draft();d.supplier_cost=12345;d.hotels[0].cost_minor=4444;d.customer_name="Impersonated";
 assert.equal((await call("/1","POST",payload(d))).status,201);
 const saved=(await call("/1")).data;
 assert.equal(saved.current.status,"draft");assert.equal(saved.history[0].revision,1);assert.equal(saved.current.snapshot.booking.customer_name,"Guest 1");assert.doesNotMatch(JSON.stringify(saved),/supplier_cost|cost_minor|Impersonated/);
 assert.equal((await call("/1","POST",payload(d))).status,409);
 const completed=await ready();
 assert.equal((await call("/1","POST",{...payload(completed,1,"final"),review_confirmed:false})).status,400);
 assert.equal((await call("/1","POST",payload(completed,1,"final",""))).status,400);
 assert.equal((await call("/1","POST",payload(completed,1,"final"),emp(1))).status,201);
 const latest=(await call("/1/revisions/2")).data,old=(await call("/1/revisions/1")).data;
 assert.equal(latest.is_latest,true);assert.equal(latest.document.status,"final");assert.equal(latest.document.created_by,"employee:1");
 assert.equal(old.is_latest,false);assert.equal(old.document.snapshot.document.hotels[0].reference,"");assert.equal(latest.document.snapshot.document.hotels[0].reference,"HTL123");assert.equal((await call("?status=final")).data.bookings.length,1);
 assert.equal(sql.prepare("SELECT count(*) n FROM crm_travel_document_versions").get().n,2);assert.deepEqual(baseline(),before);
});
test("reject invalid confirmed dates, missing reference, missing contact, duplicate itinerary, and invalid field sizes",async()=>{
 const {call,ready,payload}=fixture();
 for(const mutate of [d=>d.hotels[0].reference="",d=>d.transport[0].contact="",d=>d.hotels[0].check_out=start,d=>d.activities[0].date="2027-02-01",d=>d.start_date="",d=>d.emergency_contact="",d=>d.travellers="",d=>d.itinerary_text="Duplicate",d=>d.guest_notes="a".repeat(3001),d=>d.activities[0].time="25:00"]){
  const d=await ready();mutate(d);const result=await call("/1","POST",payload(d,0,"final"));assert.equal(result.status,400,JSON.stringify(result.data));
 }
});
test("atomic scope and revision checks block reassignment, reclassification and stale writes",async()=>{
 const {db,sql,call,draft,payload}=fixture();const d=await draft();
 db.beforeWrite=()=>sql.prepare("UPDATE crm_leads SET assigned_employee_id=2 WHERE id=1").run();
 assert.equal((await call("/1","POST",payload(d),emp(1))).status,409);
 assert.equal((await call("/1","GET",undefined,emp(1))).status,404);
 db.beforeWrite=()=>sql.prepare("UPDATE crm_booking_cases SET is_test=1 WHERE id=1").run();
 assert.equal((await call("/1","POST",payload(d))).status,409);
 assert.equal(sql.prepare("SELECT count(*) n FROM crm_travel_document_versions").get().n,0);
});
test("revision history and preview remain scoped after assignment changes",async()=>{
 const {call,draft,payload,sql}=fixture();const d=await draft();
 await call("/1","POST",payload(d),emp(1));
 assert.equal((await call("/1/revisions/1","GET",undefined,emp(1))).status,200);
 sql.prepare("UPDATE crm_leads SET assigned_employee_id=2 WHERE id=1").run();
 assert.equal((await call("/1/revisions/1","GET",undefined,emp(1))).status,404);
 assert.equal((await call("/1/revisions/1","GET",undefined,emp(2))).status,200);
 assert.equal((await call("/1/history?before=2","GET",undefined,emp(1))).status,404);
 assert.equal((await call("/1/history?before=2","GET",undefined,emp(2))).data.history.length,1);
});
test("history pagination preserves every revision and current snapshot",async()=>{
 const {sql,call,draft,payload}=fixture();
 await call("/1","POST",payload(await draft()));
 const snapshot=sql.prepare("SELECT snapshot_json FROM crm_travel_document_versions WHERE case_id=1").get().snapshot_json;
 const insert=sql.prepare("INSERT INTO crm_travel_document_versions(case_id,revision,quotation_version_id,status,snapshot_json,reason,created_by) VALUES(1,?,1,'draft',?,'Synthetic history','admin')");
 for(let rev=2;rev<=52;rev++)insert.run(rev,snapshot);
 const detail=(await call("/1")).data;
 assert.equal(detail.current.revision,52);assert.equal(detail.history.length,50);assert.equal(detail.history_next,3);
 const older=(await call("/1/history?before=3")).data;assert.deepEqual(older.history.map(x=>x.revision),[2,1]);assert.equal(older.history_next,null);
});
