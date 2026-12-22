const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const root=__dirname+"/../";
const read=p=>fs.readFileSync(root+p,"utf8");
const app=read("app-catalog-20261216.js");
const assistant=read("lead-upgrade-assistant-raised.js");
const helpers=["app-catalog-20261216.js","lead-upgrade-assistant-raised.js","admin/crm.html","employee/crm.html","lead-destination-validation.js"];
const helperFrom=s=>s.match(/function normalizeLeadDestination\(value\) \{[\s\S]*?\n\}/)[0];
const reference=helperFrom(read("lead-destination-validation.js"));
for(const file of helpers)assert.equal(helperFrom(read(file)),reference,file+" validation must agree with API");
for(const file of ["index.html","holidays.html","package.html","destination.html"]){
 const html=read(file);
 const form=html.match(/<form[^>]*id="enquiryForm"[^>]*>[\s\S]*?<\/form>/)[0];
 assert.match(form,/<input[^>]*name="destination"[^>]*\brequired\b/);
 assert.doesNotMatch(form,/Destination \(optional\)/);
 assert.match(html,/app-catalog-20261216\.js\?v=20261222-destination-required/);
}
for(const file of ["index.html","holidays.html","package.html","destination.html","destinations.html"]){
 assert.match(read(file),/lead-upgrade-assistant-raised\.js\?v=20261222-destination-required/);
}
for(const file of ["admin/crm.html","employee/crm.html"]){
 const html=read(file);
 assert.match(html,/<input[^>]*name="destination"[^>]*\brequired\b/);
 assert.match(html,/const b=leadGuestPayload\(e.target\);const destination=normalizeLeadDestination\(b.destination\);if\(!destination\)/);
}
assert.match(assistant,/q.key==="destination"&&!normalizeLeadDestination\(value\)/);
const invalid=["","   ","Other"," OTHER destination ","Other (enter destination)","__other_destination__","Not decided","Anywhere","123","...","A".repeat(151)];
const valid=["  Goa  ","Japan","Kashmir, Ladakh","दुबई"];
function mockForm(value){
 const calls=[],listeners={};let focused=false;
 const node=()=>({style:{},textContent:"",setAttribute(){},replaceChildren(){}});
 const submit=node(),confirmation=node();
 const form={querySelector:s=>s.includes("button")?submit:null,append(){},addEventListener:(type,fn)=>listeners[type]=fn,elements:{namedItem:()=>({focus:()=>{focused=true}})}};
 const context=vm.createContext({document:{getElementById:()=>form,createElement:()=>confirmation},window:{},FormData:class{get(key){return {name:"Local QA",phone:"0000000000",destination:value}[key]}},fetch:async(url,opts)=>{calls.push(JSON.parse(opts.body));return {ok:true,json:async()=>({success:true,enquiryId:1})}}});
 vm.runInContext(reference+"\n"+app.slice(app.indexOf("// Save the enquiry first"),app.indexOf("// Initialise enquiry actions")),context);
 return {calls,confirmation,focused:()=>focused,submit:()=>listeners.submit({preventDefault(){}})};
}
(async()=>{
 for(const value of invalid){
  const f=mockForm(value);await f.submit();assert.equal(f.calls.length,0,value);assert.match(f.confirmation.textContent,/at least one destination/);assert.equal(f.focused(),true);
 }
 for(const value of valid){
  const f=mockForm(value);await f.submit();assert.equal(f.calls.length,1,value);assert.equal(f.calls[0].destination,value.trim());
 }
 console.log("PASS: required fields and versioned scripts; browser and API rules agree; invalid inputs never trigger fetch; listed/custom/multi-location and Unicode entries are preserved.");
})().catch(e=>{console.error(e);process.exitCode=1});
