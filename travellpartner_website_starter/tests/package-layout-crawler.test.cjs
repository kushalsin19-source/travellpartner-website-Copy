const {test}=require("node:test");
const assert=require("node:assert/strict"), fs=require("node:fs"), vm=require("node:vm"), path=require("node:path");
const read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
const script=read("package-catalog-20261216.js");
const api="https://example.test/api/public/packages";
const p={id:357,title:"Test holiday",destination:"Test destination",duration:"4 nights",price:10000,offer_price:9000,description:"Holiday description",category:"Economy"};
const ok=x=>({ok:true,json:async()=>x});
function setup(fetch,id="357"){
 const attrs=new Map([["aria-busy","true"]]), root={innerHTML:"Loading holiday details…",querySelectorAll:()=>[],removeAttribute:k=>attrs.delete(k)};
 const form={elements:{destination:{value:""},message:{value:""}}};
 const document={head:{querySelector:()=>null,append(){}},createElement:()=>({setAttribute(){}}),getElementById:k=>k==="pd-content"?root:form};
 const context=vm.createContext({document,window:{},location:{search:"?id="+id},URLSearchParams,API_URL:api,fetch,esc:v=>String(v??""),formatPrice:v=>"INR "+v});
 const done=vm.runInContext(script,context);
 return {done,root,form,attrs};
}
test("package requests start together, placeholder persists until details load, form and pricing still render",async()=>{
 const requests=[], releases={};
 const t=setup(url=>{requests.push(url);return new Promise(resolve=>releases[url]=resolve)});
 assert.deepEqual(requests,[api+"/357/details",api]);
 assert.equal(t.attrs.get("aria-busy"),"true");
 releases[api](ok({packages:[p]}));
 await Promise.resolve();await Promise.resolve();
 assert.equal(t.attrs.get("aria-busy"),"true");
 releases[api+"/357/details"](ok({details:{highlights:["Test highlight"]}}));
 await t.done;
 assert.equal(t.attrs.has("aria-busy"),false);
 assert.match(t.root.innerHTML,/Test holiday/);
 assert.match(t.root.innerHTML,/Test highlight/);
 assert.match(t.root.innerHTML,/INR 9000/);
 assert.equal(t.form.elements.destination.value,p.destination);
 assert.equal(t.form.elements.message.value,"Interested in "+p.title);
});
test("unavailable package clears placeholder without populating form",async()=>{
 const t=setup(async url=>url===api?ok({packages:[]}):ok({details:{}}));
 await t.done;
 assert.match(t.root.innerHTML,/Package unavailable/);
 assert.equal(t.attrs.has("aria-busy"),false);
 assert.equal(t.form.elements.destination.value,"");
});
test("invalid id never calls details endpoint",async()=>{
 const requests=[];
 const t=setup(async url=>{requests.push(url);return ok({packages:[p]})},"invalid");
 await t.done;
 assert.deepEqual(requests,[api]);assert.match(t.root.innerHTML,/Package unavailable/);
 assert.equal(t.attrs.has("aria-busy"),false);
});
test("catalog network failure clears placeholder; detail failure retains overview and quote form",async()=>{
 const failed=setup(async()=>{throw Error("network")});
 await failed.done;assert.match(failed.root.innerHTML,/Unable to load package/);assert.equal(failed.attrs.has("aria-busy"),false);
 const partial=setup(async url=>{if(url!==api)throw Error("network");return ok({packages:[p]})});
 await partial.done;assert.match(partial.root.innerHTML,/Holiday description/);assert.equal(partial.form.elements.destination.value,p.destination);assert.equal(partial.attrs.has("aria-busy"),false);
});
test("initial package layout reserves viewport, dimensions and priority without changing loaded layout",()=>{
 const html=read("package.html"), css=read("package.css");
 assert.match(html,/id="pd-content" aria-live="polite" aria-busy="true"/);
 assert.match(css,/#pd-content\[aria-busy="true"\]\{min-height:100vh;min-height:100svh\}/);
 assert.match(html,/width="410" height="92" class="brand-logo"/);
 assert.match(html,/width="410" height="92" class="pf-logo"/);
 assert.match(html,/package\.css\?v=phase2a2/);
 assert.match(html,/package-catalog-20261216\.js\?v=phase2a2/);
 assert.match(script,/fetchpriority="high"/);
});
test("crawler files list canonical public landing pages only and exclude private paths",()=>{
 const robots=read("robots.txt"), xml=read("sitemap.xml");
 assert.match(robots,/^User-agent: \*\n/);
 for(const route of ["admin","employee","followups"])assert.ok(robots.includes("Disallow: /"+route+"\n"));
 assert.match(robots,/Sitemap: https:\/\/travellpartner\.in\/sitemap\.xml/);
 assert.match(xml,/<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
 const urls=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
 assert.equal(new Set(urls).size,urls.length);
 const dest=[...read("destinations.html").matchAll(/href="destination\.html\?name=([^"]+)"/g)].map(m=>m[1]);
 const expected=new Set(["/","/holidays","/destinations",...dest.map(n=>"/destination?name="+n)]);
 assert.deepEqual(new Set(urls.map(s=>{const u=new URL(s);assert.equal(u.origin,"https://travellpartner.in");return u.pathname+u.search})),expected);
});
