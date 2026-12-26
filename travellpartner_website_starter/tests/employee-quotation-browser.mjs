// Run from the website root with Playwright installed: node tests/employee-quotation-browser.mjs
// Local static files + synthetic API responses. Worker authorization is covered separately by e2e-crm-local.test.mjs.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)("playwright");
import {createServer} from "node:http";
import {readFile, mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,extname} from "node:path";
import {execFileSync} from "node:child_process";
const root=resolve(new URL("..",import.meta.url).pathname);
const types={".html":"text/html",".js":"application/javascript",".svg":"image/svg+xml",".webp":"image/webp",".ttf":"font/ttf"};
const server=createServer(async(req,res)=>{let p=resolve(root,"."+new URL(req.url,"http://localhost").pathname);if(req.url.split("?")[0].endsWith("/"))p=join(p,"index.html");if(!p.startsWith(root+"/")){res.writeHead(403).end();return}try{res.writeHead(200,{"Content-Type":types[extname(p)]||"application/octet-stream"});res.end(await readFile(p))}catch{res.end()}}).listen(0,"127.0.0.1");
await new Promise(r=>server.once("listening",r));
const base="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:["--no-sandbox"]});
const out=await mkdtemp(join(tmpdir(),"employee-quote-qa-"));
const ctx=await browser.newContext({acceptDownloads:true});
const page=await ctx.newPage(),errors=[];
page.on("pageerror",e=>errors.push(e.message));page.on("dialog",d=>d.accept());
await ctx.addInitScript(()=>{sessionStorage.setItem("travellpartner_employee_token","synthetic-employee");sessionStorage.setItem("travellpartner_admin_token","synthetic-admin")});
const lead={id:7,customer_name:"Synthetic QA Guest",destination:"Goa",travel_date:"2030-01-01",travellers:2,adult_count:2,child_count:0,infant_count:0,status:"assigned",assigned_employee_id:3};
let perms=["leads.view_assigned","quotations.manage_assigned"],assigned=true,options=[],versions=[],requests=[];
await ctx.route("https://travellpartner-admin-api.kushalsin19.workers.dev/**",async route=>{
 const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method();
 const employee=path.startsWith("/api/employee/");if(method==="OPTIONS")return route.fulfill({status:204,headers:{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS"}});
 if(!path.includes("/api/public/"))assert.equal(req.headers().authorization,employee?"Bearer synthetic-employee":"Bearer synthetic-admin");
 requests.push({path,method});
 const send=(data,status=200)=>route.fulfill({status,contentType:"application/json",headers:{"Access-Control-Allow-Origin":"*"},body:JSON.stringify({success:status<400,...data})});
 if(path.endsWith("/me"))return send({employee:{id:3,name:"QA",permissions:perms,must_change_password:false}});
 if(path.endsWith("/employees"))return send({employees:[]});
 if(path.endsWith("/crm/leads"))return send({leads:!employee||assigned?[lead]:[],next:null});
 if(path.includes("/api/public/"))return send({packages:[],items:[],next:null});
 if(path.includes("/crm/leads/7/quotations")){
  if(employee&&!perms.includes("quotations.manage_assigned"))return send({},403);
  if(employee&&!assigned)return send({},404);
  if(path.endsWith("/context"))return send({settings:{advance_percent:25}});
  if(path.endsWith("/quotations")){
   if(method==="POST"){options.push({id:11,title:req.postDataJSON().title});return send({id:11},201)}
   return send({items:options,next:null})
  }
  if(path.endsWith("/versions")){
   if(method==="POST"){const b=req.postDataJSON(),p=b.package_snapshot;const land=p.land_selling_price_minor,discount=p.pricing.discount_minor,gst=Math.round((land-discount)*p.pricing.gst_rate/100),total=land-discount+gst;versions.push({id:100+versions.length,version:versions.length+1,revision_reason:b.revision_reason,package_snapshot:{...p,pricing:{...p.pricing,gst_minor:gst,tcs_minor:0},payment:{advance_percent:25,advance_minor:total/4,balance_minor:total*3/4,beneficiary:"QA ONLY",bank_name:"Synthetic Bank",account_number:"0000000000",ifsc:"TEST0000000"},company_information:{name:"Travellpartner QA",email:"qa@example.invalid"}},selling_price_minor:total,status:"draft",created_at:"2029-12-01 10:00:00"});return send({id:versions.at(-1).id},201)}
   return send({items:versions,next:null})
  }
 }
 if(path.endsWith("/payment-settings"))return send({settings:{advance_percent:25}});
 return send({items:[],next:null});
});
try{
 await page.goto(base+"/employee/");await page.getByRole("link",{name:"Open My Quotations"}).click();
 await page.locator("#leadSelect").selectOption("7");await page.locator("#quoteTitle").fill("Synthetic Goa option");await page.getByRole("button",{name:"Create option"}).click();
 await page.getByRole("button",{name:"Build / revise quotation"}).click();const builder=page.locator("dialog.quotation-builder-dialog");
 await builder.waitFor();await builder.getByLabel("Duration (e.g. 3N/4D)").fill("3N/4D");await builder.getByLabel("Hotels, rooms and meals").fill("Synthetic Hotel — Deluxe room");await builder.getByLabel("Day-wise itinerary").fill("Day 1: Arrival\nDay 2: Sightseeing");await builder.getByLabel("Inclusions",{exact:true}).fill("Hotel and airport transfers");
 await builder.getByLabel("Total land selling price (INR)").fill("40000");await builder.getByLabel("Package classification for TCS").selectOption("domestic");await builder.getByRole("button",{name:"Save quotation",exact:true}).click();
 await builder.waitFor({state:"detached"});assert.equal(versions.length,1);
 await page.getByRole("button",{name:"View versions"}).click();await page.getByRole("button",{name:"Quotation summary"}).click();const preview=page.locator("dialog.customer-quote-preview");await preview.waitFor();
 assert.equal(await preview.getByRole("button",{name:"Record customer acceptance"}).count(),0);
 for(const [label,ext] of [["Download Premium PDF","pdf"],["Download Word (.docx)","docx"]]){
  const dlPromise=page.waitForEvent("download",{timeout:60000});await preview.getByRole("button",{name:label,exact:true}).click();const download=await dlPromise;
  const file=join(out,"quote."+ext);await download.saveAs(file);const bytes=await readFile(file);assert.ok(bytes.length>1000);assert.equal(bytes.subarray(0,ext==="pdf"?4:2).toString(),ext==="pdf"?"%PDF":"PK");
  if(ext==="docx"){const xml=execFileSync("unzip",["-p",file,"word/document.xml"]).toString();assert.match(xml,/Synthetic QA Guest/);assert.match(xml,/Synthetic Hotel/);assert.match(xml,/42,000/)}
  console.log(label+" verified: "+bytes.length+" bytes");
 }
 // Reassign while preview remains open. Any new export must be refused and remove customer details.
 assigned=false;await preview.getByRole("button",{name:"Download Word (.docx)",exact:true}).click();await preview.waitFor({state:"detached"});assert.equal(await page.locator("#workspace").isVisible(),false);
 await page.goto(base+"/employee/quotations.html?lead=7");await page.getByText("This lead is not assigned to you.").waitFor();assert.equal(await page.locator("#detail").isVisible(),false);
 assigned=true;perms=["leads.view_assigned"];await page.goto(base+"/employee/quotations.html?lead=7");await page.getByText("Quotation access not assigned.").waitFor();assert.equal(await page.locator("#workspace").isVisible(),false);
 await page.goto(base+"/admin/crm.html");await page.getByText("Synthetic QA Guest",{exact:true}).waitFor();assert.equal(await page.evaluate(()=>typeof openQuoteBuilder),"function");
 assert.deepEqual(errors,[]);assert.ok(requests.some(r=>r.path.endsWith("/context")));console.log("Employee navigation, create, preview, actual downloads, reassignment, missing permission and admin shared script passed. Artifacts: "+out);
}finally{await browser.close();server.close()}
