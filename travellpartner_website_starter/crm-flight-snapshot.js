// Customer-facing flight data only. Money is stored in integer paise.
export function validateFlightSnapshot(input){
 const modes=["none","booked","one_way","round_trip","multi_city"];
 if(!input||!modes.includes(input.mode))throw Error("Invalid flight requirement");
 const str=(v,max=254)=>{if(v==null)return "";if(typeof v!=="string"||v.length>max)throw Error("Invalid flight text");return v.trim()};
 const money=v=>{if(!Number.isSafeInteger(v)||v<0||v>100000000000)throw Error("Invalid airfare");return v};
 const count=v=>{if(!Number.isSafeInteger(v)||v<0||v>10000)throw Error("Invalid passenger count");return v};
 const airport=v=>{const a=str(v,3).toUpperCase();if(!/^[A-Z]{3}$/.test(a))throw Error("Enter three-letter airport code");return a};
 const timestamp=v=>{const t=str(v,40);if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(t)||!Number.isFinite(Date.parse(t)))throw Error("Flight date and time must include timezone");return t};
 if(input.mode==="none")return {mode:"none",sectors:[],selling_price_minor:0};
 if(input.entry_method==="screenshot"){
 const images=input.images;if(!Array.isArray(images)||!images.length||images.length>4)throw Error("Add one to four flight screenshots");
 let size=0;for(const img of images){if(typeof img!=="string"||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(img))throw Error("Invalid screenshot");size+=img.length;if(size>450000)throw Error("Flight screenshots exceed storage limit");const bytes=atob(img.slice(23));if(bytes.charCodeAt(0)!==255||bytes.charCodeAt(1)!==216||bytes.charCodeAt(2)!==255)throw Error("Invalid JPEG screenshot")}
 const sectors=input.sectors?.length?validateFlightSnapshot({mode:"booked",sectors:input.sectors}).sectors:[];
 return {mode:input.mode,entry_method:"screenshot",images,sectors,selling_price_minor:input.mode==="booked"?0:money(input.selling_price_minor),notes:str(input.notes,2000)};
 }
 if(!Array.isArray(input.sectors)||input.sectors.length>30||(!input.sectors.length&&input.mode!=="booked"))throw Error("Invalid flight sectors");
 const sectors=input.sectors.map(s=>{const departure=timestamp(s.departure),arrival=timestamp(s.arrival);if(Date.parse(arrival)<=Date.parse(departure))throw Error("Arrival must follow departure");const airline=str(s.airline),flight_number=str(s.flight_number,20),from=airport(s.from),to=airport(s.to);if(!airline||!flight_number||from===to)throw Error("Enter valid airline, flight number and route");return {airline,flight_number,from,to,departure,arrival,departure_terminal:str(s.departure_terminal,30),arrival_terminal:str(s.arrival_terminal,30),cabin:str(s.cabin,40),checkin_baggage:str(s.checkin_baggage,100),cabin_baggage:str(s.cabin_baggage,100),meal:str(s.meal,100),fare_conditions:str(s.fare_conditions,2000)}});
 if(input.mode==="booked")return {mode:input.mode,sectors,selling_price_minor:0};
 const fares={};let total=0,passengers=0;
 for(const type of ["adult","child","infant"]){const f=input.fares?.[type]??{count:0,price_minor:0};const n=count(f.count),price=money(f.price_minor);fares[type]={count:n,price_minor:price};passengers+=n;total+=n*price;}
 if(!passengers||!Number.isSafeInteger(total))throw Error("Invalid passenger total");
 return {mode:input.mode,sectors,fares,selling_price_minor:total,fare_valid_until:input.fare_valid_until?timestamp(input.fare_valid_until):null,notes:str(input.notes,2000)};
}
