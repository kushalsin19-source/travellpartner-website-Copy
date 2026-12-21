import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { crmOperationsApi } from "../crm-operations-api.js";

const schema = name => readFileSync(new URL("../"+name,import.meta.url),"utf8");
const admin = {sub:"admin"};
const employee = id => ({role:"employee",id,must_change_password:false,permissions:["bookings.manage_assigned"]});
function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE employee_accounts(id INTEGER PRIMARY KEY,name TEXT NOT NULL);
    CREATE TABLE crm_leads(id INTEGER PRIMARY KEY, customer_name TEXT, destination TEXT, travel_date TEXT, status TEXT, assigned_employee_id INTEGER REFERENCES employee_accounts(id));
    CREATE TABLE crm_quotations(id INTEGER PRIMARY KEY, lead_id INTEGER REFERENCES crm_leads(id), title TEXT);
    CREATE TABLE crm_quotation_versions(id INTEGER PRIMARY KEY, quotation_id INTEGER REFERENCES crm_quotations(id), version INTEGER, package_snapshot TEXT);
    INSERT INTO employee_accounts VALUES(1,'Employee A'),(2,'Employee B');
  `);
  sql.exec(schema("crm-booking-schema.sql"));sql.exec(schema("crm-booking-test-mode.sql"));
  const fixture = (id,assignment,isTest,confirmed,date="2026-12-21") => {
    sql.prepare("INSERT INTO crm_leads VALUES(?,?,?,?,?,?)").run(id,"Customer "+id,"Bali",date,confirmed?"confirmed":"quoted",assignment);
    sql.prepare("INSERT INTO crm_quotations VALUES(?,?,?)").run(id,id,"Bali holiday "+id);
    sql.prepare("INSERT INTO crm_quotation_versions VALUES(?,?,?,?)").run(id,id,1,JSON.stringify({
      duration:"5N / 6D",travel_date:date,hotels:"Hotel Legacy",transfers:"Airport pickup",
      accommodation:[{hotel:"Hotel A",city:"Ubud",check_in:"2026-12-21",check_out:"2026-12-26",rooms:[{room_type:"Deluxe",meal_plan:"Breakfast",quantity:1}]}],
      transportation:[{service:"Airport pickup",from:"Airport",to:"Hotel A",mode:"Private",pickup_time:"09:00"}],
      itinerary_days:[{day:1,title:"Arrival",description:"Arrival at airport"}],
      pricing:{supplier_cost:100},payment:{bank_account:"PRIVATE BANK DETAILS"}
    }));
    sql.prepare("INSERT INTO crm_booking_cases(id,lead_id,quotation_version_id,total_minor,advance_required_minor,accepted_by,acceptance_note,booking_code,confirmed_at,is_test) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(id,id,id,2500000,500000,"admin","Customer acceptance",confirmed?(isTest?"TP-TEST-":"TP-BK-")+String(id).padStart(6,"0"):null,confirmed?"2026-12-19":null,isTest);
    if(confirmed){
      sql.prepare("INSERT INTO crm_booking_payments(case_id,amount_minor,mode,transaction_reference,paid_on,submitted_by,status,reviewed_by,reviewed_at) VALUES(?,500000,'upi',?,'2026-12-19','admin','verified','admin','2026-12-19')").run(id,"verified"+id);
      sql.prepare("INSERT INTO crm_booking_payments(case_id,amount_minor,mode,transaction_reference,paid_on,submitted_by) VALUES(?,100000,'upi',?,'2026-12-19','admin')").run(id,"pending"+id);
    }
  };
  fixture(1,1,0,true);fixture(2,2,0,true);fixture(3,1,1,true);fixture(4,1,0,false);fixture(5,null,0,true,"December 2026");
  const snapshot = () => ["crm_leads","crm_booking_cases","crm_booking_payments","crm_quotation_versions"].map(t=>sql.prepare("SELECT * FROM "+t+" ORDER BY id").all());
  const before=snapshot();
  sql.exec(schema("crm-operations-schema.sql"));sql.exec(schema("crm-operations-schema.sql"));
  assert.deepEqual(snapshot(),before,"schema is additive and repeatable");
  class D1Statement {
    constructor(query,args=[]){this.query=query;this.args=args;}
    bind(...args){return new D1Statement(this.query,args);}
    async first(){return sql.prepare(this.query).get(...this.args)||null;}
    async all(){return {results:sql.prepare(this.query).all(...this.args)};}
    async run(){return {meta:{changes:Number(sql.prepare(this.query).run(...this.args).changes)}};}
  }
  const db={
    prepare(q){return new D1Statement(q);},
    async batch(statements){
      if(db.beforeBatch){const hook=db.beforeBatch;db.beforeBatch=null;hook();}
      sql.exec("BEGIN");
      try{const r=[];for(const s of statements)r.push(await s.run());sql.exec("COMMIT");return r;}
      catch(e){sql.exec("ROLLBACK");throw e;}
    }
  };
  const call=async(identity,route="",method="GET",body,role=identity?.sub==="admin"?"admin":"employee")=>{
    const res=await crmOperationsApi(new Request("https://test.invalid/api/"+role+"/crm/operations"+route,{method,headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)}),{DB:db},identity);
    return {status:res.status,data:await res.json()};
  };
  const body=async(id=1,identity=admin)=>{const {data}=await call(identity,"/"+id);return {...data.operation};};
  return {sql,db,call,body,fixture,snapshot,before};
}

test("admin sees only confirmed live bookings, no write on read",async()=>{
  const {call,sql}=database();
  const {status,data}=await call(admin);
  assert.equal(status,200);assert.deepEqual(data.bookings.map(b=>b.id),[1,2,5]);
  assert.equal(data.bookings[0].balance_minor,2000000);assert.equal(data.bookings[0].pending_minor,100000);
  assert.equal(data.bookings[0].stage,"not_started");assert.equal(data.bookings[0].start_date,"2026-12-21");assert.equal(data.bookings[2].start_date,"");
  assert.equal(sql.prepare("SELECT count(*) AS n FROM crm_booking_operations").get().n,0);
});
test("authorization, employee assignment, test and unconfirmed cases",async()=>{
  const {call,body}=database();
  assert.equal((await call(null)).status,403);
  assert.equal((await call({...employee(1),permissions:[]})).status,403);
  assert.equal((await call({...employee(1),must_change_password:true})).status,403);
  assert.equal((await call(employee(1),"","GET",undefined,"admin")).status,403);
  assert.equal((await call(admin,"","GET",undefined,"employee")).status,403);
  assert.deepEqual((await call(employee(1))).data.bookings.map(b=>b.id),[1]);
  for(const id of [2,3,4,5])assert.equal((await call(employee(1),"/"+id)).status,404);
  for(const id of [3,4])assert.equal((await call(admin,"/"+id)).status,404);
  assert.equal((await call(employee(2),"/1","PUT",await body())).status,404);
  assert.equal((await call(admin,"/1","DELETE")).status,405);
  assert.equal((await call(admin,"?after=-1")).status,400);
});
test("quotation context is read-only and excludes payment and pricing",async()=>{
  const {call}=database();
  const {data}=await call(employee(1),"/1");
  assert.equal(data.quotation.accommodation[0].hotel,"Hotel A");
  assert.equal(data.quotation.transportation[0].pickup_time,"09:00");
  assert.equal(data.quotation.itinerary_days[0].title,"Arrival");
  assert.equal(data.quotation.payment,undefined);assert.equal(data.quotation.pricing,undefined);
  assert.equal(data.operation.revision,0);assert.equal(data.history.length,0);
});
test("checklist creation, save, history and existing records unaffected",async()=>{
  const {call,body,snapshot,before,sql}=database();
  let record=await body();
  record.tasks.hotels={status:"done",notes:"Hotel ref 123"};record.internal_notes="Confirm pickup";
  let result=await call(employee(1),"/1","PUT",record);
  assert.equal(result.status,200);assert.equal(result.data.revision,1);
  let detail=(await call(admin,"/1")).data;
  assert.equal(detail.operation.tasks.hotels.notes,"Hotel ref 123");
  assert.equal(detail.operation.stage,"preparing");assert.equal(detail.operation.pretrip_done,1);
  assert.equal(detail.history[0].actor,"employee:1");
  assert.match(detail.history[0].summary,/Hotel confirmations/);
  assert.equal((await call(admin,"/1","PUT",record)).status,409);
  record=detail.operation;
  record.tasks.transport={status:"done",notes:"Driver confirmed"};
  record.tasks.driver={status:"not_applicable",notes:"Shared SIC service"};
  record.tasks.vouchers={status:"done",notes:"Issued ref V001"};
  record.tasks.briefing={status:"done",notes:"Customer briefed on phone"};
  result=await call(admin,"/1","PUT",record);
  assert.equal(result.status,200);
  detail=(await call(admin,"/1")).data;assert.equal(detail.operation.stage,"ready");assert.equal(detail.operation.pretrip_done,5);assert.equal(detail.history.length,2);
  assert.equal((await call(admin,"/1","PUT",detail.operation)).data.unchanged,true);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM crm_booking_operations_history").get().n,2);
  assert.deepEqual(snapshot(),before,"sales, booking, payments, quotation untouched");
});
test("validation: dates, task status, mandatory notes, actual completion, feedback",async()=>{
  const {call,body}=database();
  for(const patch of [
    v=>v.tasks.hotels.status="done",
    v=>v.tasks.vouchers={status:"not_applicable",notes:"skip"},
    v=>v.tasks.driver={status:"not_applicable",notes:""},
    v=>v.end_date="2000-01-01",
    v=>v.start_date="2026-02-31",
    v=>v.tasks.departure={status:"done",notes:""},
    v=>v.tasks.completion={status:"done",notes:""},
    v=>v.tasks.feedback={status:"done",notes:"review"},
    v=>v.tasks.hotels.notes="x".repeat(2001),
    v=>v.tasks.extra={status:"done",notes:""},
  ]){const record=await body();if(patch.toString().includes("departure"))record.start_date="2999-01-01";patch(record);assert.equal((await call(admin,"/1","PUT",record)).status,400,patch.toString());}
  let rec=await body();rec.start_date="2020-01-01";rec.end_date="2020-01-06";rec.tasks.departure={status:"done",notes:"Departed"};
  assert.equal((await call(admin,"/1","PUT",rec)).status,200);assert.equal((await body()).stage,"travelling");
  rec=await body();rec.tasks.completion.status="done";assert.equal((await call(admin,"/1","PUT",rec)).status,200);
  rec=await body();assert.equal(rec.stage,"completed");rec.tasks.feedback={status:"done",notes:"Feedback requested"};
  assert.equal((await call(admin,"/1","PUT",rec)).status,200);
});
test("reassignment during save prevents writes and audit, and removes access",async()=>{
  const {sql,db,call,body}=database();let rec=await body(1,employee(1));rec.internal_notes="will not save";
  db.beforeBatch=()=>sql.exec("UPDATE crm_leads SET assigned_employee_id=2 WHERE id=1");
  assert.equal((await call(employee(1),"/1","PUT",rec)).status,409);
  assert.equal((await call(employee(1),"/1")).status,404);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM crm_booking_operations_history").get().n,0);
  assert.equal((await call(employee(2),"/1")).status,200);
});
test("pagination returns defined page boundaries and excludes test data",async()=>{
  const {fixture,call}=database();for(let id=6;id<=110;id++)fixture(id,1,0,true);
  const first=(await call(admin)).data;
  assert.equal(first.bookings.length,100);assert.equal(first.next_after,102);
  const second=(await call(admin,"?after="+first.next_after)).data;
  assert.equal(second.bookings.length,8);assert.equal(second.next_after,null);
});
