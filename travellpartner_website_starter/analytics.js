// Production only. No customer details are sent in custom events.
window.tpTrack = function(event) {
 if(location.hostname !== "travellpartner.in" || localStorage.getItem("tp_analytics_consent") !== "granted") return;
 window.dataLayer = window.dataLayer || [];
 window.dataLayer.push({event});
};
if(location.hostname === "travellpartner.in" && localStorage.getItem("tp_analytics_consent") === "granted"){
 window.dataLayer = window.dataLayer || [];
 window.dataLayer.push({"gtm.start":Date.now(),event:"gtm.js"});
 const script=document.createElement("script");
 script.async=true;
 script.src="https://www.googletagmanager.com/gtm.js?id=GTM-MRK4TBBD";
 document.head.append(script);
 document.addEventListener("click",e=>{
  const a=e.target.closest?.("a[href]");
  if(!a)return;
  try{const u=new URL(a.href);if(["wa.me","api.whatsapp.com","web.whatsapp.com"].includes(u.hostname))window.tpTrack("whatsapp_click");}catch{}
 },true);
}
