const {test}=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const root=path.resolve(__dirname,".."),read=file=>fs.readFileSync(path.join(root,file),"utf8");
const script=read("image-performance-v1.js"),manifestScript=read("image-variants-v1.js");
function mock(matches){
  const listeners={},timers=[],slides=Array.from({length:5},()=>element({"data-tp-deferred":"images/destinations/bali/photo-01.webp"}));
  const media={matches,addEventListener(type,fn){listeners.media=fn}};
  const window={matchMedia(){return media}};
  const context=vm.createContext({window,document:{addEventListener(type,fn){listeners[type]=fn},querySelector(){return {querySelectorAll(){return slides}}}},setTimeout(fn,delay){timers.push({fn,delay});return timers.length},clearTimeout(){}});
  vm.runInContext(manifestScript+"\n"+script,context);
  return {window,listeners,timers,slides,media};
}
function element(attrs={}){
 const map=new Map(Object.entries(attrs));
 return {tagName:"IMG",getAttribute:k=>map.get(k),hasAttribute:k=>map.has(k),setAttribute:(k,v)=>map.set(k,v),removeAttribute:k=>map.delete(k)};
}
test("responsive variants only apply to known local and current main repository files",()=>{
 const t=mock(false),api=t.window.TPImages,local="images/destinations/kashmir/photo-01.webp";
 const a=api.attributes(local,"100vw");assert.match(a.src,/^\/images\/optimized-v1\//);assert.match(a.srcset,/640w/);assert.match(a.srcset,/960w/);assert.match(a.srcset,/photo-01.webp 1600w/);assert.equal(a["data-tp-original"],local);
 const raw="https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/main/travellpartner_website_starter/"+local;
 assert.equal(api.attributes(raw,"100vw").src,a.src);assert.equal(api.attributes(raw,"100vw")["data-tp-original"],raw);
 for(const unknown of ["images/new-upload.jpg","https://example.com/a.jpg","https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/another/"+local,"constructor"]){assert.equal(api.attributes(unknown,"100vw").src,unknown);assert.equal(api.attributes(unknown,"100vw").srcset,undefined);}
 assert.match(api.markup('https://example.com/a?x="&y',"100vw"),/&quot;&amp;/);
});
test("every manifest derivative exists, is smaller than its original, and has an immutable content hash",()=>{
 const {window}=mock(false),crypto=require("node:crypto");
 for(const [source,[width,list]] of Object.entries(window.TP_IMAGE_VARIANTS)){
  assert.ok(width>0);const original=fs.statSync(path.join(root,source));
  for(const [w,file] of list){
   assert.ok(w<=width);const bytes=fs.readFileSync(path.join(root,file));assert.ok(bytes.length<original.size);
   assert.equal(path.basename(file),crypto.createHash("sha256").update(bytes).digest("hex").slice(0,24)+".webp");
  }
 }
});
test("mobile and reduced-motion do not initiate deferred slide downloads",()=>{
 const t=mock(false);t.listeners.DOMContentLoaded();assert.equal(t.timers.length,0);assert.ok(t.slides.every(s=>!s.hasAttribute("src")));
});
test("desktop slideshow is staggered and uses safe original fallback on failure",()=>{
 const t=mock(true);t.listeners.DOMContentLoaded();assert.deepEqual(t.timers.map(x=>x.delay),[600,5600,10600,15600,20600]);
 t.timers[0].fn();const slide=t.slides[0];assert.match(slide.getAttribute("src"),/optimized-v1/);assert.ok(!t.slides[1].hasAttribute("src"));
 let stopped=false;t.listeners.error({target:slide,stopImmediatePropagation(){stopped=true}});
 assert.equal(slide.getAttribute("src"),"images/destinations/bali/photo-01.webp");assert.ok(!slide.hasAttribute("srcset"));assert.ok(stopped);
});
test("public HTML retains first high-priority image, five deferred slides and original lightbox",()=>{
 const home=read("index.html"),hero=home.match(/<div class="tp-hero-scenes"[\s\S]*?<\/div>/)[0];
 assert.equal((hero.match(/data-tp-deferred=/g)||[]).length,5);assert.equal((hero.match(/\ssrc="/g)||[]).length,1);assert.match(hero,/fetchpriority="high"/);
 for(const file of ["index.html","destinations.html","destination.html","holidays.html","package.html"]){
  const s=read(file);assert.match(s,/image-variants-v1\.js/);assert.match(s,/image-performance-v1\.js/);
  for(const match of s.matchAll(/images\/optimized-v1\/[a-f0-9]+\.webp/g))assert.ok(fs.existsSync(path.join(root,match[0])));
 }
 assert.match(read("package-catalog-20261216.js"),/dialog\.querySelector\("img"\)\.src=photos\[current\]/);
 assert.match(read("app-catalog-20261216.js"),/TPImages\.markup\(p\.image_url/);
});
