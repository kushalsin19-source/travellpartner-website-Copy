// Optional real Chromium test. All responses and customer values are synthetic.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),http=require("node:http"),{execFileSync}=require("node:child_process"),{chromium}=require("playwright");
const root=path.resolve(__dirname,".."),dir=process.env.DOCUMENT_TEST_DIR||fs.mkdtempSync(path.join(os.tmpdir(),"tp-travel-docs-"));
const start="2027-01-10",end="2027-01-13";
const booking={case_id:1,booking_code:"TP-BK-SYNTHETIC",customer_name:"Synthetic Guest",destination:"Goa",quote_version:2,company:{name:"Travellpartner",phone:"Synthetic support 001",email:"support@example.invalid",website:"https://example.invalid"}};
const seed={start_date:start,end_date:end,travellers:"2 adults",emergency_contact:"Synthetic emergency phone",guest_notes:"Guest-only instructions",hotels:[{city:"Goa",hotel:"Synthetic Hotel",address:"Hotel address",check_in:start,check_out:end,rooms:"1 Deluxe · Breakfast",reference:"",contact:"Hotel support",notes:""}],transport:[{service:"Airport pickup",mode:"Private",from:"Airport",to:"Synthetic Hotel",date:start,time:"15:30",vehicle:"Sedan",meeting_point:"Arrival gate",reference:"",contact:"",notes:""}],activities:[],itinerary:[{date:start,title:"Arrival",description:"First schedule marker. "+("Explore the scheduled destination with your confirmed travel partner. ".repeat(85))+" Final schedule marker.",overnight:"Goa",meals:"Breakfast",transfer:"Private"}],itinerary_text:""};
(async()=>{
 const server=http.createServer((req,res)=>{const file=path.resolve(root,"."+new URL(req.url,"http://localhost").pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}const ext=path.extname(file);res.setHeader("Content-Type",ext===".js"?"text/javascript":ext===".svg"?"image/svg+xml":"text/html");fs.createReadStream(file).pipe(res)});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));const url="http://127.0.0.1:"+server.address().port;
 let browser;try{
  browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true});
  const page=await browser.newPage({viewport:{width:1280,height:900}});await page.addInitScript(()=>sessionStorage.setItem("travellpartner_admin_token","synthetic"));
  page.on("dialog",d=>d.type()==="prompt"?d.accept("Synthetic revision review"):d.accept());
  let revisions=[],denied=false,conflict=false;
  await page.route("https://travellpartner-admin-api.kushalsin19.workers.dev/**",async route=>{
   const req=route.request(),u=new URL(req.url()),suffix=u.pathname.replace("/api/admin/crm/travel-documents","");
   const send=(status,body)=>route.fulfill({status,json:body,headers:{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS"}});
   if(req.method()==="OPTIONS")return send(204,{});
   assert.equal(req.headers().authorization,"Bearer synthetic");
   if(denied)return send(401,{success:false});
   const current=revisions.at(-1)||null;
   if(!suffix)return send(200,{success:true,bookings:[{id:1,booking_code:booking.booking_code,customer_name:booking.customer_name,destination:booking.destination,travel_date:start,revision:current?.revision,status:current?.status}],next_after:null});
   if(suffix==="/1"&&req.method()==="GET")return send(200,{success:true,booking,seed:current?null:seed,current,history:revisions.slice().reverse().map(({snapshot,...r})=>r),history_next:null});
   if(suffix==="/1"&&req.method()==="POST"){
    if(conflict){conflict=false;return send(409,{success:false,message:"Booking access or document revision changed. Reload before saving."})}
    const body=req.postDataJSON();assert.equal(body.base_revision,revisions.length);
    const r={revision:revisions.length+1,status:body.status,reason:body.reason,created_by:"admin",created_at:"2026-12-22 10:00:00",snapshot:{booking,document:body.document}};revisions.push(r);
    return send(201,{success:true,revision:r.revision,status:r.status});
   }
   const m=suffix.match(/^\/1\/revisions\/(\d+)$/);
   if(m)return send(200,{success:true,document:revisions[Number(m[1])-1],is_latest:Number(m[1])===revisions.length});
   return send(404,{success:false});
  });
  await page.goto(url+"/admin/travel-documents.html");
  await page.getByRole("button",{name:"Open pack"}).click();
  await page.getByRole("button",{name:"Save draft"}).click();
  await page.getByText("Draft saved.",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Preview latest saved revision"}).click();
  await page.getByText("DRAFT — NOT FOR TRAVEL",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Close preview"}).click();
  await page.getByRole("button",{name:"Hotels",exact:true}).click();await page.getByLabel("Hotel confirmation reference").fill("HTL-SYNTH");
  await page.getByRole("button",{name:"Transport",exact:true}).click();await page.getByLabel("Driver / guest contact").fill("Synthetic driver");
  await page.getByRole("button",{name:"Activities",exact:true}).click();await page.getByRole("button",{name:"+ Add activity"}).click();
  await page.getByLabel("Activity / ticket name").fill("Synthetic Tour");await page.getByLabel("Confirmation / ticket reference").fill("ACT-SYNTH");await page.getByLabel("Activity date").fill(start);await page.getByLabel("Activity time (local)").fill("10:00");await page.getByLabel("Meeting point / location").fill("Tour meeting point");
  conflict=true;await page.getByRole("button",{name:"Finalize reviewed pack"}).click();await page.getByText(/Booking access or document revision changed/).waitFor();
  await page.getByRole("button",{name:"Finalize reviewed pack"}).click();await page.getByText(/Finalized revision saved/).waitFor();
  assert.equal(revisions.length,2);assert.equal(revisions[1].snapshot.document.activities[0].reference,"ACT-SYNTH");assert.equal(revisions[1].snapshot.document.hotels[0].reference,"HTL-SYNTH");
  assert.equal(revisions[0].snapshot.document.hotels[0].reference,"");
  for(const [kind,expected] of [["combined",["Hotel vouchers","Transport vouchers","Activity vouchers","Travel itinerary","Final schedule marker."]],["confirmation",["Booking confirmation"]],["hotels",["HTL-SYNTH"]],["transport",["Synthetic driver"]],["activities",["ACT-SYNTH"]],["itinerary",["Final schedule marker."]]]){
   await page.locator("#docType").selectOption(kind);await page.getByRole("button",{name:"Preview latest saved revision"}).click();await page.locator("#preview").waitFor();
   await page.locator(".paper-logo").evaluate(img=>img.decode());assert.ok(await page.locator(".paper-logo").evaluate(el=>el.naturalWidth>0));
   const file=path.join(dir,kind+".pdf");await page.pdf({path:file,preferCSSPageSize:true,printBackground:true});
   const content=execFileSync("pdftotext",[file,"-"],{encoding:"utf8"});assert.match(content,/Synthetic Guest/);assert.match(content,/Synthetic emergency phone/);assert.doesNotMatch(content,/Finalize reviewed pack|DRAFT — NOT FOR TRAVEL|HISTORICAL REVISION|Print \/ Save/);
   for(const value of expected)assert.ok(content.includes(value),kind+" missing "+value);
   if(kind==="combined")assert.ok(content.split("\f").filter(x=>x.trim()).length>1,"long combined PDF must span pages");
   await page.getByRole("button",{name:"Close preview"}).click();
  }
  await page.locator("#docType").selectOption("combined");await page.locator("#history button").last().click();await page.getByText("HISTORICAL REVISION — NOT CURRENT",{exact:true}).waitFor();await page.getByText("DRAFT — NOT FOR TRAVEL",{exact:true}).waitFor();
  denied=true;await page.getByRole("button",{name:"Print / Save as PDF"}).click();await page.getByText("Session expired or missing. Please sign in again.",{exact:true}).waitFor();assert.equal(await page.locator("#paper").innerText(),"");
  console.log("PASS: real Chromium editor, save/conflict/finalize, six A4 PDF types including multi-page itinerary, draft/history watermarks, logo, and revoked-session print guard. Files: "+dir);
 }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
