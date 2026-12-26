import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateQuotationTravelDates as check} from "../crm-travel-date-check.js";

function flight(from,to,departure,arrival){return {from,to,departure,arrival}}
const direct=[
 flight("DEL","DPS","2026-12-23T22:36:00+05:30","2026-12-24T05:40:00+08:00"),
 flight("DPS","DEL","2026-12-28T08:36:00+08:00","2026-12-28T12:40:00+05:30")
];
const base=()=>({travel_date:"2026-12-23",duration:"4N / 5D",flights:{mode:"round_trip",sectors:structuredClone(direct)},
 accommodation:[{hotel:"Example stay",check_in:"2026-12-24",check_out:"2026-12-28"}],
 itinerary_days:[{date:"2026-12-24",title:"Arrival at Bali Airport"},{date:"2026-12-25",title:"Leisure"},{date:"2026-12-26",title:"Sightseeing"},{date:"2026-12-27",title:"Leisure"},{date:"2026-12-28",title:"Checkout and transfer to airport"}],
 transportation:[{service:"Airport pickup",mode:"Private",date:"2026-12-24"},{service:"Airport drop",mode:"Private",date:"2026-12-28"}]});
test("the user's Bali mismatch is blocked, and both hotel errors identify exact local dates",()=>{
 const p=base();p.duration="6N7D";p.accommodation=[{hotel:"Kuta",check_in:"2026-12-23",check_out:"2026-12-27"},{hotel:"Ubud",check_in:"2026-12-27",check_out:"2026-12-29"}];p.itinerary_days=[{date:"2026-12-23",title:"Arrival at Bali Airport, Meet & Greet and Transfer to Kuta Hotel"},{date:"2026-12-29",title:"After breakfast, Check Out & transfer to airport."}];
 const r=check(p);
 assert.ok(r.errors.some(m=>m.includes("Kuta")&&m.includes("2026-12-24")));
 assert.ok(r.errors.some(m=>m.includes("Ubud")&&m.includes("2026-12-28")));
 assert.ok(r.errors.some(m=>m.includes("before destination flight arrival")));
 assert.ok(r.errors.some(m=>m.includes("after the return journey")));
});
test("valid overnight outbound, local arrival dates, and land arrival or origin departure header",()=>{
 const p=base();assert.deepEqual(check(p),{errors:[],warnings:[]});
 p.travel_date="2026-12-24";assert.deepEqual(check(p),{errors:[],warnings:[]});
});
test("outbound flight-only itinerary day and intentionally reserved preceding night are review warnings, not errors",()=>{
 const p=base();p.duration="5N6D";p.itinerary_days.unshift({date:"2026-12-23",title:"Overnight flight to Bali"});p.accommodation[0].check_in="2026-12-23";
 const r=check(p);assert.deepEqual(r.errors,[]);assert.ok(r.warnings.some(x=>x.includes("travel-only")));assert.ok(r.warnings.some(x=>x.includes("pre-booked night")));
});
test("return overnight home-travel day is allowed after leaving destination",()=>{
 const p=base();p.flights.sectors[1]=flight("DPS","DEL","2026-12-28T23:30:00+08:00","2026-12-29T04:00:00+05:30");
 p.itinerary_days.push({date:"2026-12-29",title:"Return home"});p.duration="5N6D";
 assert.deepEqual(check(p).errors,[]);assert.ok(check(p).warnings.some(x=>x.includes("return-travel day")));
});
test("connected outbound and return journeys compare destination arrival and return departure, not connection dates",()=>{
 const p=base();p.flights.sectors=[
 flight("DEL","SIN","2026-12-23T20:00:00+05:30","2026-12-24T03:00:00+08:00"),
 flight("SIN","DPS","2026-12-24T06:00:00+08:00","2026-12-24T09:00:00+08:00"),
 flight("DPS","SIN","2026-12-28T22:00:00+08:00","2026-12-29T00:30:00+08:00"),
 flight("SIN","DEL","2026-12-29T03:00:00+08:00","2026-12-29T06:30:00+05:30")];
 assert.deepEqual(check(p),{errors:[],warnings:[]});
 p.transportation[1].date="2026-12-29";assert.ok(check(p).errors.some(x=>x.includes("Airport drop")));
});
test("overlapping flight sectors and reversed itinerary dates cannot pass",()=>{
 const p=base();p.flights.sectors[1]=flight("DPS","DEL","2026-12-24T04:00:00+08:00","2026-12-24T09:00:00+05:30");
 p.itinerary_days[1].date="2026-12-24";
 assert.ok(check(p).errors.some(x=>x.includes("preceding flight arrives")));
 assert.ok(check(p).errors.some(x=>x.includes("previous dated day")));
});
test("multi-city, one-way, partial screenshot, and guest-booked flights are not misclassified",()=>{
 for(const flights of [
  {mode:"multi_city",sectors:direct},{mode:"one_way",sectors:[direct[0]]},
  {mode:"round_trip",entry_method:"screenshot",sectors:[]},
  {mode:"round_trip",entry_method:"screenshot",sectors:[direct[0]]},
  {mode:"booked",sectors:[]}]){
  const r=check({...base(),flights});assert.deepEqual(r.errors,[]);assert.ok(r.warnings.length>0);
 }
});
test("land-only multi-hotel packages are allowed, incomplete itinerary dates prompt review, invalid hotel dates blocked",()=>{
 const p=base();p.flights={mode:"none"};p.travel_date="2026-12-24";p.accommodation=[{hotel:"A",check_in:"2026-12-24",check_out:"2026-12-26"},{hotel:"B",check_in:"2026-12-26",check_out:"2026-12-28"}];
 assert.deepEqual(check(p),{errors:[],warnings:[]});
 p.itinerary_days=[p.itinerary_days[0],p.itinerary_days[4]];assert.deepEqual(check(p).errors,[]);assert.ok(check(p).warnings.some(x=>x.includes("gap")));
 p.accommodation[1].check_out="2026-12-25";assert.ok(check(p).errors.some(x=>x.includes("check-out")));
});
test("same-day reciprocal flights can be recognized and historical unstructured data can be reviewed",()=>{
 const p={travel_date:"2026-12-22",duration:"1D",flights:{mode:"round_trip",sectors:[flight("DEL","BOM","2026-12-22T07:00:00+05:30","2026-12-22T09:00:00+05:30"),flight("BOM","DEL","2026-12-22T18:00:00+05:30","2026-12-22T20:00:00+05:30")]},itinerary_days:[{date:"2026-12-22",title:"Day trip"}]};
 assert.deepEqual(check(p),{errors:[],warnings:[]});assert.deepEqual(check({destination:"Goa",travel_date:"January 2027",itinerary:"Legacy"}),{errors:[],warnings:[]});
});
test("date guard is wired to builder, share, export and acceptance without adding anything to the printable article",()=>{
 const page=readFileSync(new URL("../quotation-builder.js",import.meta.url),"utf8");
 for(const action of ['saving the quotation','PDF export','Word export','WhatsApp sharing','booking acceptance']) assert.ok(page.includes('confirmQuotationTravelDates('+(action==="saving the quotation"?"snapshot":"p")+',"'+action+'")'),action);
 assert.ok(page.includes('d.insertBefore(dateNotice,doc)'));
 assert.ok(!page.includes('doc.append(dateNotice)'));
 assert.ok(page.includes('downloadPremiumQuotationV14(doc,'));
 for(const name of ['crm-quotations-api.js','crm-bookings-api.js']){
  const api=readFileSync(new URL("../"+name,import.meta.url),"utf8");
  assert.match(api,/import \{validateQuotationTravelDates\}/);assert.match(api,/if\(dateReview\.errors\.length\)/);
 }
});

