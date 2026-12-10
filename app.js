const STORAGE_KEY="fairway_courses_v1";
const screens=[...document.querySelectorAll(".screen")];
const navItems=[...document.querySelectorAll(".nav-item")];
let courses=loadCourses(),activeCourseId=null,activeHoleNumber=1,map=null,coursePreviewMap=null,drawnItems=null,drawControl=null;
function loadCourses(){try{const saved=JSON.parse(localStorage.getItem(STORAGE_KEY));if(Array.isArray(saved))return saved;}catch(e){console.warn("Could not read saved courses",e);}return [{id:"buckeye-hills",name:"Buckeye Hills Country Club",location:"Greenfield, Ohio",holes:createHoles(),importedFeatures:[],createdAt:new Date().toISOString()}];}
function createHoles(){return Array.from({length:18},(_,i)=>({number:i+1,par:null,strokeIndex:null,yardage:null,features:[]}));}
function saveCourses(){localStorage.setItem(STORAGE_KEY,JSON.stringify(courses));}
const OSM_ATTRIBUTION='<div class="import-attribution">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · Data available under the Open Database License (ODbL).</div>';
function setImportStatus(message){document.getElementById("import-status").textContent=message;}
function escapeHTML(value){return String(value||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function searchCourses(){
 const query=document.getElementById("course-search").value.trim(),host=document.getElementById("import-results");
 host.innerHTML="";if(!query){setImportStatus("Enter a course name, city or ZIP code.");return;}
 if(!navigator.onLine){setImportStatus("Course search requires an internet connection.");return;}
 setImportStatus("Searching public course listings…");
 try{
  const url="https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&countrycodes=us&q="+encodeURIComponent(query);
  const response=await fetch(url,{headers:{Accept:"application/json"}});
  if(!response.ok)throw new Error("Course search service returned HTTP "+response.status);
  const results=await response.json();
  const filtered=results.filter(r=>/golf|country club/i.test([r.name,r.type,r.class,r.display_name].join(" ")));
  const candidates=filtered;
  if(!candidates.length){setImportStatus("No golf-course listing was found for that search. Try adding the city and state, or create the course manually.");return;}
  setImportStatus("Choose the correct result. Fairway will then look for mapped golf features nearby.");
  candidates.forEach(result=>{
   const card=document.createElement("div");card.className="import-result";
   const copy=document.createElement("div");copy.className="import-result-copy";
   const strong=document.createElement("strong");strong.textContent=result.name||result.display_name.split(",")[0];
   const small=document.createElement("small");small.textContent=result.display_name;
   copy.append(strong,small);
   const button=document.createElement("button");button.className="primary-button compact";button.textContent="Import";
   button.addEventListener("click",()=>importCourseResult(result,button));
   card.append(copy,button);host.appendChild(card);
  });
  host.insertAdjacentHTML("beforeend",OSM_ATTRIBUTION);
 }catch(error){console.error(error);setImportStatus("We couldn't search right now. Please try again in a moment.");}
}
document.getElementById("search-courses").addEventListener("click",searchCourses);
document.getElementById("course-search").addEventListener("keydown",e=>{if(e.key==="Enter")searchCourses();});
function osmKind(tags){const g=tags.golf||tags.leisure;if(g==="tee")return"tee";if(g==="green")return"green";if(g==="fairway")return"fairway";if(g==="bunker")return"bunker";if(g==="water_hazard"||g==="water")return"water";if(g==="hole")return"fairway";if(tags.natural==="water")return"water";return null;}
function featureHoleNumber(tags){const raw=tags["golf:hole"]||tags.hole||tags.ref||"";const match=String(raw).match(/(?:^|\D)(1[0-8]|[1-9])(?:$|\D)/);return match?Number(match[1]):null;}
function osmElementToFeature(element){
 const tags=element.tags||{},kind=osmKind(tags);if(!kind)return null;
 let geometry;
 if(element.type==="node"&&element.lat!=null)geometry={type:"Point",coordinates:[element.lon,element.lat]};
 else if(element.geometry&&element.geometry.length>1){const coords=element.geometry.map(p=>[p.lon,p.lat]);const closed=coords.length>3&&coords[0][0]===coords[coords.length-1][0]&&coords[0][1]===coords[coords.length-1][1];geometry=closed?{type:"Polygon",coordinates:[coords]}:{type:"LineString",coordinates:coords};}
 else if(element.center)geometry={type:"Point",coordinates:[element.center.lon,element.center.lat]};
 else return null;
 return {type:"Feature",properties:{kind,source:"OpenStreetMap",osmType:element.type,osmId:element.id,tags},geometry,holeNumber:featureHoleNumber(tags)};
}
async function importCourseResult(result,button){
 button.disabled=true;button.textContent="Importing…";
 const name=result.name||result.display_name.split(",")[0],location=result.display_name;
 const lat=Number(result.lat),lon=Number(result.lon);
 const sourceId=result.osm_type+"/"+result.osm_id;const sameSource=courses.find(c=>c.sourceId===sourceId);if(sameSource){setImportStatus("That course is already in your library.");button.disabled=false;button.textContent="Already Added";return;}let course=courses.find(c=>c.name.trim().toLowerCase()===name.trim().toLowerCase());if(course){course.location=location;course.source="OpenStreetMap";course.sourceId=sourceId;course.coordinates=[lat,lon];course.importedFeatures=course.importedFeatures||[];course.holes=course.holes&&course.holes.length?course.holes:createHoles();}else{course={id:"osm-"+result.osm_type+"-"+result.osm_id,name,location,holes:createHoles(),importedFeatures:[],source:"OpenStreetMap",sourceId,coordinates:[lat,lon],createdAt:new Date().toISOString()};}
 try{
  const query='[out:json][timeout:25];(nwr(around:2500,'+lat+','+lon+')["golf"];nwr(around:2500,'+lat+','+lon+')["leisure"="golf_course"];);out center geom;';
  const endpoint="https://overpass-api.de/api/interpreter?data="+encodeURIComponent(query);
  const response=await fetch(endpoint);if(!response.ok)throw new Error("Map data service returned HTTP "+response.status);
  const data=await response.json(),seen=new Set();
  (data.elements||[]).forEach(element=>{
   const feature=osmElementToFeature(element);if(!feature)return;
   const key=feature.properties.osmType+"/"+feature.properties.osmId;if(seen.has(key))return;seen.add(key);
   const number=feature.holeNumber;
   if(number&&course.holes[number-1])course.holes[number-1].features.push(feature);
   else course.importedFeatures.push(feature);
  });
  const mapped=course.holes.filter(h=>h.features.length).length;
  if(!courses.includes(course))courses.push(course);saveCourses();renderCourses();renderImportSummary(course,mapped);
  openCourse(course.id);
 }catch(error){
  console.error(error);
  // Keep the course import useful even if detailed map extraction is temporarily unavailable.
  course.mapImportError=error.message;
  if(!courses.includes(course))courses.push(course);saveCourses();renderCourses();
  setImportStatus("Course details were added, but map features could not be retrieved. You can still edit the course manually.");
  openCourse(course.id);
 }
}
function renderImportSummary(course,mapped){
 const count=course.importedFeatures.length+course.holes.reduce((sum,h)=>sum+h.features.length,0);
 setImportStatus("Imported "+course.name+". Found "+count+" mapped course features; "+mapped+" holes had features assigned automatically. Hole pars and tee yardages may still need to be entered.");
}
function showScreen(id){screens.forEach(s=>s.classList.toggle("active",s.id===id));navItems.forEach(n=>n.classList.toggle("active",n.dataset.go===id));window.scrollTo({top:0,behavior:"instant"});if(id==="hole-editor")setTimeout(()=>{if(map)map.invalidateSize();},120);}
document.querySelectorAll("[data-go]").forEach(el=>el.addEventListener("click",()=>showScreen(el.dataset.go)));
document.getElementById("open-rangefinder").addEventListener("click",()=>showScreen("rangefinder"));
document.getElementById("open-scorecard").addEventListener("click",()=>showScreen("scorecard"));
document.getElementById("open-shots").addEventListener("click",()=>showScreen("shots"));
function renderCourses(){const host=document.getElementById("course-list");host.innerHTML="";if(!courses.length){host.innerHTML='<div class="empty-card"><span class="empty-icon">⛳</span><strong>No courses yet</strong><p>Add a course to begin building your library.</p></div>';return;}courses.forEach(course=>{const mapped=course.holes.filter(h=>h.features&&h.features.length).length;const btn=document.createElement("button");btn.className="course-card";btn.innerHTML='<span class="course-thumb">⛳</span><span class="course-card-copy"><strong></strong><small></small></span><span class="course-arrow">›</span>';btn.querySelector("strong").textContent=course.name;btn.querySelector("small").textContent=(course.location||"Location not set")+" · "+mapped+"/18 holes mapped"+(course.source?" · Imported":"");btn.addEventListener("click",()=>openCourse(course.id));host.appendChild(btn);});}
function currentCourse(){return courses.find(c=>c.id===activeCourseId);}
function openCourse(id){activeCourseId=id;const c=currentCourse();if(!c)return;document.getElementById("detail-course-name").textContent=c.name;document.getElementById("detail-course-location").textContent=(c.location||"Location not set")+(c.source?" · Imported from OpenStreetMap":"");const loose=(c.importedFeatures||[]).length;document.getElementById("imported-map-note").textContent=loose?loose+" imported map features are available, but OpenStreetMap did not identify their hole numbers. You can still add precise hole layouts in the editor.":(c.source?"No unassigned map features were found; check each hole and fill in any missing scorecard details.":"");renderHoles();renderImportedCourseMap(c);showScreen("course-detail");}
function renderImportedCourseMap(course){
 const host=document.getElementById("imported-map-preview");
 if(coursePreviewMap){coursePreviewMap.remove();coursePreviewMap=null;}
 const features=[...(course.importedFeatures||[]),...(course.holes||[]).flatMap(h=>h.features||[])];
 if(!features.length){host.innerHTML="";return;}
 host.innerHTML='<div class="section-heading"><h2>Imported Map Features</h2><span class="muted small">'+features.length+' features</span></div><div id="imported-course-map" class="imported-course-map"></div><p class="field-help">These are features found in public map data. Features without a hole number remain at course level until you assign or redraw them.</p>';
 setTimeout(()=>{
  if(!window.L||!document.getElementById("imported-course-map"))return;
  const center=course.coordinates||[39.35,-83.39];
  coursePreviewMap=L.map("imported-course-map").setView(center,16);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:20,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(coursePreviewMap);
  const layer=L.geoJSON({type:"FeatureCollection",features},{style:featureStyle,pointToLayer:(f,latlng)=>L.circleMarker(latlng,{radius:7,...featureStyle(f)})}).addTo(coursePreviewMap);
  const bounds=layer.getBounds();if(bounds.isValid())coursePreviewMap.fitBounds(bounds.pad(.18));
 },160);
}
function renderHoles(){const c=currentCourse();if(!c)return;const mapped=c.holes.filter(h=>h.features&&h.features.length).length;document.getElementById("course-hole-count").textContent=mapped+" / 18";document.getElementById("course-progress-fill").style.width=(mapped/18*100)+"%";const grid=document.getElementById("hole-grid");grid.innerHTML="";c.holes.forEach(h=>{const b=document.createElement("button");b.className="hole-tile"+(h.features&&h.features.length?" complete":"");b.innerHTML='<strong></strong><small></small>';b.querySelector("strong").textContent="Hole "+h.number;b.querySelector("small").textContent=(h.par?"Par "+h.par:"Set par")+(h.yardage?" · "+h.yardage+" yd":"");b.addEventListener("click",()=>openHole(h.number));grid.appendChild(b);});}
function addCourse(){const name=prompt("Enter the golf course name:");if(!name||!name.trim())return;const location=prompt("Enter the city and state (optional):","")||"";const course={id:"course-"+Date.now(),name:name.trim(),location:location.trim(),holes:createHoles(),importedFeatures:[],createdAt:new Date().toISOString()};courses.push(course);saveCourses();renderCourses();openCourse(course.id);}
document.getElementById("add-course").addEventListener("click",addCourse);
document.getElementById("add-holes").addEventListener("click",()=>{const c=currentCourse();if(!c)return;if(c.holes.length!==18)c.holes=createHoles();saveCourses();renderHoles();});
document.getElementById("edit-course-info").addEventListener("click",()=>{const c=currentCourse();if(!c)return;const name=prompt("Course name:",c.name);if(name===null)return;const location=prompt("Course location:",c.location||"");if(location===null)return;c.name=name.trim()||c.name;c.location=location.trim();saveCourses();openCourse(c.id);renderCourses();});
function openHole(number){activeHoleNumber=number;const c=currentCourse(),h=c.holes.find(x=>x.number===number);if(!h)return;document.getElementById("hole-title").textContent="Hole "+number;document.getElementById("hole-par").value=h.par||4;document.getElementById("hole-index").value=h.strokeIndex||"";document.getElementById("hole-yardage").value=h.yardage||"";showScreen("hole-editor");setTimeout(()=>initHoleMap(h.features||[]),150);}
function featureStyle(feature){const t=feature.properties&&feature.properties.kind;const styles={tee:{color:"#176b4b",fillColor:"#176b4b",fillOpacity:.8},green:{color:"#398b45",fillColor:"#72bb69",fillOpacity:.55},fairway:{color:"#699d48",fillColor:"#b4d69b",fillOpacity:.45},bunker:{color:"#b18a35",fillColor:"#e5c77b",fillOpacity:.75},water:{color:"#2788ad",fillColor:"#65b6d2",fillOpacity:.65},path:{color:"#8d795c",weight:4}};return styles[t]||{color:"#176b4b"};}
function initHoleMap(features){if(!window.L){document.getElementById("hole-map").innerHTML="Map library could not load. Connect to the internet and refresh.";return;}if(map){map.remove();map=null;}map=L.map("hole-map",{zoomControl:true}).setView([39.35,-83.39],16);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:20,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);drawnItems=new L.FeatureGroup().addTo(map);if(features&&features.length){const geo={type:"FeatureCollection",features};L.geoJSON(geo,{style:featureStyle,pointToLayer:(f,latlng)=>L.circleMarker(latlng,{radius:9,...featureStyle(f)})}).eachLayer(layer=>drawnItems.addLayer(layer));const bounds=drawnItems.getBounds();if(bounds.isValid())map.fitBounds(bounds.pad(.25));}drawControl=new L.Control.Draw({position:"topleft",draw:{polyline:{shapeOptions:{color:"#8d795c",weight:4}},polygon:{allowIntersection:false,showArea:true,shapeOptions:{color:"#699d48"}},rectangle:false,circle:false,circlemarker:false,marker:{repeatMode:false},},edit:{featureGroup:drawnItems,remove:true}});map.addControl(drawControl);map.on(L.Draw.Event.CREATED,e=>{const layer=e.layer;const type=e.layerType;let kind="fairway";if(type==="marker"){kind="tee";layer.setIcon(L.divIcon({className:"tee-pin",html:'<span style="display:block;width:17px;height:17px;border-radius:50%;background:#176b4b;border:3px solid white;box-shadow:0 1px 5px #333"></span>',iconSize:[17,17],iconAnchor:[8,8]}));}else{const answer=prompt("What are you marking? Type: green, fairway, bunker, water, or path","green");if(!answer)return;kind=answer.toLowerCase().trim();if(!["green","fairway","bunker","water","path"].includes(kind)){alert("Use green, fairway, bunker, water, or path.");return;}layer.setStyle(featureStyle({properties:{kind}}));}layer.feature={type:"Feature",properties:{kind},geometry:layer.toGeoJSON().geometry};drawnItems.addLayer(layer);});map.on(L.Draw.Event.EDITED,()=>{});map.on(L.Draw.Event.DELETED,()=>{});}
document.getElementById("back-to-course").addEventListener("click",()=>{if(map){map.remove();map=null;}openCourse(activeCourseId);});
document.getElementById("save-hole").addEventListener("click",()=>{const c=currentCourse();if(!c||!map)return;const h=c.holes.find(x=>x.number===activeHoleNumber);h.par=Number(document.getElementById("hole-par").value)||null;h.strokeIndex=Number(document.getElementById("hole-index").value)||null;h.yardage=Number(document.getElementById("hole-yardage").value)||null;h.features=drawnItems.getLayers().map(layer=>{const f=layer.toGeoJSON();f.properties={...(f.properties||{}),kind:(layer.feature&&layer.feature.properties&&layer.feature.properties.kind)||"fairway"};return f;});saveCourses();if(map){map.remove();map=null;}openCourse(activeCourseId);});
document.getElementById("clear-map").addEventListener("click",()=>{if(!drawnItems)return;if(confirm("Remove all drawings from this hole?"))drawnItems.clearLayers();});
document.getElementById("locate-map").addEventListener("click",()=>{if(!navigator.geolocation){alert("GPS is not available in this browser.");return;}navigator.geolocation.getCurrentPosition(pos=>{if(map)map.setView([pos.coords.latitude,pos.coords.longitude],18);},err=>alert(err.message),{enableHighAccuracy:true,timeout:15000});});
function updateConnection(){const online=navigator.onLine,el=document.getElementById("connection");el.innerHTML='<i></i> '+(online?"Online":"Offline");el.classList.toggle("offline",!online);}window.addEventListener("online",updateConnection);window.addEventListener("offline",updateConnection);updateConnection();
document.getElementById("request-location").addEventListener("click",()=>{const status=document.getElementById("gps-status");if(!navigator.geolocation){status.textContent="Location is not supported by this browser.";return;}status.textContent="Requesting GPS location…";navigator.geolocation.getCurrentPosition(pos=>{status.textContent="GPS acquired · ±"+Math.round(pos.coords.accuracy)+" m accuracy.";},err=>{status.textContent=err.message||"Unable to get your location. Check location permissions.";},{enableHighAccuracy:true,timeout:15000,maximumAge:5000});});
renderCourses();
if("serviceWorker" in navigator&&location.protocol!=="file:"){window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(err=>console.error("Service worker registration failed",err)));}