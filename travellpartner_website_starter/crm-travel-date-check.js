// Shared quotation consistency check: browser and Worker use identical rules.
// Compare local calendar dates, not UTC days. Never rewrite a quote or its PDF.
const day = value => {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:$|T\d{2}:\d{2})/.test(text)) return "";
  const date = text.slice(0, 10);
  const utc = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(utc) && new Date(utc).toISOString().slice(0, 10) === date ? date : "";
};
const daysBetween = (a,b) => (Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000;
const list = value => Array.isArray(value) ? value : [];
const airport = value => String(value || "").trim().toUpperCase();
const min = values => values.filter(Boolean).sort()[0] || "";
const max = values => values.filter(Boolean).sort().at(-1) || "";
const label = (value, fallback) => String(value || fallback).replace(/\s+/g," ").slice(0,100);
const arrivalTitle = /\b(?:arrival\s+(?:at|in|to)|arriv(?:e|ing)\s+(?:at|in)|meet\s*(?:&|and)\s*greet|airport\s*pick[ -]?up|hotel\s+check[ -]?in)\b/i;
const departureTitle = /\b(?:check[ -]?out|airport\s*drop|transfer\s+to\s+(?:the\s+)?airport|departure\s+(?:from|to)|depart\s+from)\b/i;

// For a return itinerary, look for unambiguous outbound and inbound journeys.
// Direct reciprocal sectors are clear even for a same-day turnaround. Longer
// gaps and surface transfers split connections. If there are more than two
// journeys (stopovers, internal flights, incomplete OCR), do not guess.
function roundTripBounds(sectors) {
  if (sectors.length < 2) return null;
  const groups = [[sectors[0]]];
  for (let i=1;i<sectors.length;i++) {
    const prev=sectors[i-1],cur=sectors[i];
    const gap=Date.parse(cur.departure)-Date.parse(prev.arrival);
    if (airport(prev.to)!==airport(cur.from) || gap>=24*3600000) groups.push([cur]);
    else groups.at(-1).push(cur);
  }
  const reciprocal = sectors.length===2 &&
    airport(sectors[0].to)===airport(sectors[1].from) &&
    airport(sectors[0].from)===airport(sectors[1].to);
  if(reciprocal)return {out:sectors[0],inbound:sectors[1]};
  // A short open-jaw surface journey could just be an incomplete flight list.
  // Require a plausible return to the originating airport for connection inference.
  if(groups.length!==2 || airport(sectors[0].from)!==airport(sectors.at(-1).to))return null;
  return {out:groups[0].at(-1),inbound:groups[1][0]};
}

export function validateQuotationTravelDates(snapshot) {
  const p=snapshot && typeof snapshot==="object" ? snapshot : {};
  const errors=[],warnings=[];
  const error=message=>errors.push(message),warn=message=>warnings.push(message);
  const travel=day(p.travel_date),stays=list(p.accommodation), itinerary=list(p.itinerary_days),transport=list(p.transportation);
  const stayDates=[],datedDays=[];
  let previous="";
  for(const [i,d] of itinerary.entries()){
    const date=day(d?.date);
    if(d?.date&&!date){error("Itinerary day "+(i+1)+": enter a valid calendar date.");continue}
    if(!date)continue;
    if(previous&&date<=previous)error("Itinerary day "+(i+1)+" ("+date+") must be after the previous dated day ("+previous+").");
    else if(previous&&daysBetween(previous,date)>1)warn("There is a gap between itinerary dates "+previous+" and "+date+". Check for missing days.");
    previous=date;datedDays.push({date,title:label(d?.title,"Day "+(i+1)),index:i});
  }
  for(const [i,h] of stays.entries()){
    const name=label(h?.hotel,"Hotel "+(i+1)),checkIn=day(h?.check_in),checkOut=day(h?.check_out);
    if(!checkIn||!checkOut){error(name+": enter valid check-in and check-out dates.");continue}
    if(checkOut<=checkIn){error(name+": check-out ("+checkOut+") must be after check-in ("+checkIn+").");continue}
    stayDates.push({name,checkIn,checkOut});
  }
  const firstDay=datedDays[0]?.date||"",lastDay=datedDays.at(-1)?.date||"";
  const firstStay=min(stayDates.map(h=>h.checkIn)),lastStay=max(stayDates.map(h=>h.checkOut));
  const duration=String(p.duration||"").match(/(\d+)\s*(?:nights?|n)\s*(?:\/|[-,]|and)?\s*(\d+)\s*(?:days?|d)\b/i);
  if(duration&&firstDay&&lastDay&&datedDays.length===itinerary.length&&Number(duration[2])!==daysBetween(firstDay,lastDay)+1){
    warn("Quoted duration is "+duration[2]+" days, but dated itinerary spans "+(daysBetween(firstDay,lastDay)+1)+" calendar days. Review travel days and overnight journeys.");
  }

  const f=p.flights||{mode:"none"},raw=f.mode==="none"?[]:list(f.sectors);
  const sectors=[];
  for(const [i,s] of raw.entries()){
    const dep=day(s?.departure),arr=day(s?.arrival);
    if(!dep||!arr||!Number.isFinite(Date.parse(s?.departure))||!Number.isFinite(Date.parse(s?.arrival))||Date.parse(s.arrival)<=Date.parse(s.departure)){
      error("Flight sector "+(i+1)+": enter valid departure and arrival dates/times with arrival after departure.");continue;
    }
    if(sectors.length&&Date.parse(s.departure)<Date.parse(sectors.at(-1).arrival))error("Flight sector "+(i+1)+" departs before the preceding flight arrives. Check sector order and time zones.");
    sectors.push(s);
  }
  let arrival="",departure="",journeyStart="",journeyEnd="";
  if(sectors.length){
    journeyStart=day(sectors[0].departure);journeyEnd=day(sectors.at(-1).arrival);
    if(f.mode==="round_trip"&&sectors.length===raw.length){
      const bounds=roundTripBounds(sectors);
      if(bounds){arrival=day(bounds.out.arrival);departure=day(bounds.inbound.departure)}
      else warn("Return-flight destination arrival and departure cannot be identified reliably from these sectors. Manually compare the flight tickets with hotels and itinerary.");
    }else{
      warn("Flight direction or trip boundaries are not automatically established for this "+String(f.mode||"flight").replaceAll("_"," ")+" arrangement. Review the local destination dates manually.");
    }
  }else if(f.mode&&f.mode!=="none"){
    warn("No structured flight sectors are available. Compare the screenshot or guest-booked ticket dates with the hotel and itinerary before sharing.");
  }

  if(travel){
    // The header may legitimately use the outbound flight departure OR local
    // destination arrival, or first itinerary date for land-only quotations.
    const known=[journeyStart,arrival,firstDay,firstStay].filter(Boolean);
    if(known.length&&!known.includes(travel))warn("Travel date ("+travel+") differs from the first dated flight, itinerary or hotel. Confirm the intended start date.");
  }else if(p.travel_date&& (firstDay||firstStay||sectors.length)){
    warn("Travel date is not a single YYYY-MM-DD calendar date. Review it against the structured dates.");
  }

  if(arrival&&departure){
    const start=min([journeyStart,arrival]),end=max([journeyEnd,departure]);
    for(const d of datedDays){
      if(start&&d.date<start)error("Itinerary '"+d.title+"' on "+d.date+" is before the outbound journey ("+start+").");
      else if(end&&d.date>end)error("Itinerary '"+d.title+"' on "+d.date+" is after the return journey ("+end+").");
      else if(d.date<arrival){
        // A flight-only day before an overnight arrival is valid; a destination
        // arrival or pickup on that day is not.
        if(arrivalTitle.test(d.title))error("Itinerary '"+d.title+"' on "+d.date+" is before destination flight arrival ("+arrival+").");
        else warn("Itinerary '"+d.title+"' on "+d.date+" precedes destination arrival ("+arrival+"). Confirm it is a travel-only day.");
      }else if(d.date>departure){
        if(departureTitle.test(d.title)||arrivalTitle.test(d.title))error("Itinerary '"+d.title+"' on "+d.date+" is after destination flight departure ("+departure+").");
        else warn("Itinerary '"+d.title+"' on "+d.date+" is after destination departure ("+departure+"). Confirm it is a return-travel day.");
      }
    }
    for(const h of stayDates){
      if(h.checkOut<=arrival||h.checkIn>=departure){
        error(h.name+": hotel stay "+h.checkIn+" to "+h.checkOut+" is outside the destination flight window "+arrival+" to "+departure+".");
        continue;
      }
      if(h.checkIn<arrival){
        const contradictory=datedDays.some(d=>d.date<arrival&&d.date>=h.checkIn&&arrivalTitle.test(d.title));
        if(contradictory||daysBetween(h.checkIn,arrival)>1)error(h.name+": check-in "+h.checkIn+" precedes destination flight arrival "+arrival+".");
        else warn(h.name+": check-in "+h.checkIn+" is before flight arrival "+arrival+". Confirm any intentionally pre-booked night.");
      }
      if(h.checkOut>departure){
        const contradictory=datedDays.some(d=>d.date>departure&&d.date<=h.checkOut&&departureTitle.test(d.title));
        if(contradictory||daysBetween(departure,h.checkOut)>1)error(h.name+": check-out "+h.checkOut+" is after destination flight departure "+departure+".");
        else warn(h.name+": check-out "+h.checkOut+" is after flight departure "+departure+". Confirm any intentionally reserved extra night.");
      }
    }
    for(const t of transport){
      const date=day(t?.date);if(!date||t?.mode==="Self-arranged")continue;
      const service=label(t.service,"Transfer");
      if(date<arrival||date>departure)error(service+" on "+date+" is outside the destination flight window "+arrival+" to "+departure+".");
    }
  }else if(firstStay&&lastStay&&firstDay&&lastDay){
    // Land-only, one-way, and multi-city arrangements can legitimately have
    // separate travel days, overnight transport, or deliberately partial stays.
    if(firstStay<firstDay||lastStay>lastDay)warn("Hotel stay dates ("+firstStay+" to "+lastStay+") extend beyond the dated itinerary ("+firstDay+" to "+lastDay+"). Check whether this is intentional.");
  }
  return {errors:[...new Set(errors)],warnings:[...new Set(warnings)]};
}
