/* Public photo presentation only. Original URLs remain available and unchanged. */
(() => {
  "use strict";
  const manifest = window.TP_IMAGE_VARIANTS || {};
  const rawPrefix = "https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/main/travellpartner_website_starter/";
  const esc = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function variants(url) {
    const path = String(url).startsWith(rawPrefix) ? String(url).slice(rawPrefix.length) : String(url).replace(/^\//,"");
    return Object.prototype.hasOwnProperty.call(manifest,path) ? manifest[path] : null;
  }
  function attributes(url, sizes) {
    const entry = variants(url);
    if (!entry) return {src:url};
    const [width, list] = entry;
    const candidates = list.map(([w,path]) => [w,"/"+path]);
    // Retain original for higher-resolution or full-size rendering.
    if (candidates[candidates.length-1][0] < width) candidates.push([width,url]);
    return {src:candidates[0][1], srcset:candidates.map(([w,path])=>path+" "+w+"w").join(", "),sizes, "data-tp-original":url};
  }
  function markup(url, sizes) {
    return Object.entries(attributes(url,sizes)).map(([key,value]) => key+'="'+esc(value)+'"').join(" ");
  }
  function apply(img,url,sizes) {
    const attrs = attributes(url,sizes);
    img.removeAttribute("srcset");
    img.removeAttribute("sizes");
    img.removeAttribute("data-tp-original");
    for (const key of ["data-tp-original","sizes","srcset","src"]) {
      if (Object.prototype.hasOwnProperty.call(attrs,key)) img.setAttribute(key,attrs[key]);
    }
  }
  // Capture errors before a photo-specific fallback runs. On retry, remove
  // the responsive attributes to prevent the browser reselecting the failed file.
  document.addEventListener("error",event => {
    const img=event.target;
    if (img?.tagName !== "IMG" || !img.hasAttribute("data-tp-original")) return;
    const original=img.getAttribute("data-tp-original");
    img.removeAttribute("data-tp-original");
    img.removeAttribute("srcset");
    img.removeAttribute("sizes");
    if (img.getAttribute("src") !== original) {
      event.stopImmediatePropagation();
      img.setAttribute("src",original);
    }
  },true);
  function startHero() {
    const hero=document.querySelector(".tp-hero-scenes");
    if (!hero || typeof window.matchMedia !== "function") return;
    const motion=window.matchMedia("(min-width:701px) and (prefers-reduced-motion:no-preference)");
    const slides=[...hero.querySelectorAll("[data-tp-deferred]")];
    let timers=[];
    function schedule() {
      timers.forEach(clearTimeout);timers=[];
      if (!motion.matches) return;
      slides.forEach((slide,i)=>{
        if (slide.hasAttribute("src")) return;
        timers.push(setTimeout(()=>{
          if (motion.matches && !slide.hasAttribute("src")) {
            apply(slide,slide.getAttribute("data-tp-deferred"),"(max-width:700px) 760px, 100vw");
          }
        }, 600+i*5000));
      });
    }
    schedule();
    if (motion.addEventListener) motion.addEventListener("change",schedule);
    else if (motion.addListener) motion.addListener(schedule);
  }
  document.addEventListener("DOMContentLoaded",startHero,{once:true});
  window.TPImages={attributes,markup,apply};
})();
